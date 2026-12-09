import { stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { AbortFlag, SearchEngine, SearchListener } from "../../application/ports/SearchEngine";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { splitByAnchors, workerCount } from "../../domain/index/worker-plan";
import { SegmentProgress } from "../../domain/progress/SegmentProgress";
import { HitStore } from "../../domain/search/HitStore";
import { workerRegex } from "../../domain/search/matcher";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { runWorkers } from "./run-workers";
import { SearchJob, SearchWorkerMessage } from "./worker-jobs";

/** Searches a file with one worker per range of index anchors, so each knows
 *  the number of its first line; hits come back as transferred typed
 *  arrays, in file order once joined by worker. */
export class WorkerSearchEngine implements SearchEngine {
  constructor(private readonly script = join(__dirname, "search-worker.js")) {}

  async search(
    file: { path: string; index: SparseLineIndex },
    query: SearchQuery & { workers: number },
    listener: SearchListener,
    abort: AbortFlag,
  ): Promise<HitStore> {
    const store = new HitStore();
    if (!query.query) return store;
    const { size } = await stat(file.path);
    if (size === 0) {
      store.seal();
      return store;
    }
    const ranges = splitByAnchors(file.index, size, workerCount(size, query.workers, Math.max(1, availableParallelism())));
    const regex = query.isRegex ? workerRegex(query) : undefined;
    const needle = Buffer.from(query.query, "utf8");
    const jobs: SearchJob[] = ranges.map((range, workerId) => ({
      filePath: file.path,
      ...range,
      workerId,
      needle,
      caseInsensitive: !query.caseSensitive,
      wholeWord: query.wholeWord && !query.isRegex,
      isRegex: query.isRegex,
      regexSource: regex?.source,
      regexFlags: regex?.flags,
    }));
    const progress = new SegmentProgress(ranges.map((range) => range.endByte - range.startByte), size);
    await runWorkers<SearchJob, SearchWorkerMessage>(this.script, jobs, (message, i, control) => {
      // A stopped worker exits with code 1, which runWorkers ignores: settle
      // here or the aborted search never ends.
      if (abort.aborted) return control.stop();
      if (message.type === "hits") {
        const { workerId, lines, cols, lens, count } = message;
        store.appendBatch(workerId, { lines, cols, lens, count });
        listener.onCount(store.count);
      } else if (message.type === "progress") {
        progress.update(i, message.bytesProcessed);
        if (progress.due(Date.now())) listener.onProgress(progress.bytesDone(), size);
      } else if (message.type === "done") {
        progress.complete(i);
        listener.onProgress(progress.bytesDone(), size);
        control.resolve();
      } else {
        control.reject(new Error(`Worker #${i}: ${message.message}`));
      }
    });
    listener.onProgress(size, size);
    store.seal();
    return store;
  }
}

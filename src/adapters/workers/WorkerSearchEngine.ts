import { stat } from "node:fs/promises";
import { availableParallelism, totalmem } from "node:os";
import { join } from "node:path";
import { SearchEngine, SearchListener } from "../../application/ports/SearchEngine";
import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { lineMarksWithin } from "../../domain/index/line-marks";
import { LineRange, splitByAnchors, workerCount } from "../../domain/index/worker-plan";
import { SegmentProgress } from "../../domain/progress/SegmentProgress";
import { defaultMaxHits } from "../../domain/search/hit-limit";
import { HitStore } from "../../domain/search/HitStore";
import { workerRegex } from "../../domain/search/matcher";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { runWorkers, WorkerControl } from "./run-workers";
import { SearchJob, SearchWorkerMessage } from "./worker-jobs";

type Query = SearchQuery & { workers: number; maxHits?: number };

function jobsFor(file: { path: string; index: SparseLineIndex }, query: Query, ranges: LineRange[]): SearchJob[] {
  const regex = query.isRegex ? workerRegex(query) : undefined;
  const needle = Buffer.from(query.query, "utf8");
  return ranges.map(({ startByte, endByte, startLine, endLine }, workerId) => ({
    filePath: file.path,
    startByte,
    endByte,
    startLine,
    marks: lineMarksWithin(file.index, { startByte, endByte }),
    workerId,
    needle,
    caseInsensitive: !query.caseSensitive,
    wholeWord: query.wholeWord && !query.isRegex,
    isRegex: query.isRegex,
    regexSource: regex?.source,
    regexFlags: regex?.flags,
    wideLines: endLine > 0xffffffff,
  }));
}

/** Searches a file with one worker per range of index anchors, so each knows
 *  the number of its first line; hits come back as transferred typed
 *  arrays, in file order once joined by worker. At the hit limit the
 *  workers stop and the store keeps what it has, marked truncated. */
export class WorkerSearchEngine implements SearchEngine {
  constructor(private readonly script = join(__dirname, "search-worker.js")) {}

  async search(file: { path: string; index: SparseLineIndex }, query: Query, listener: SearchListener, abort: AbortFlag): Promise<HitStore> {
    const store = new HitStore();
    if (!query.query) return sealed(store);
    const { size } = await stat(file.path);
    // Never past what the index describes: the file may have grown since,
    // and line numbers there would mean nothing.
    const eof = file.index.eofOffset;
    const total = eof > 0 ? Math.min(size, eof) : size;
    if (total === 0) return sealed(store);
    if (abort.aborted) throw new AbortError();
    const maxHits = typeof query.maxHits === "number" && query.maxHits >= 1 ? Math.floor(query.maxHits) : defaultMaxHits(totalmem());
    const ranges = splitByAnchors(file.index, total, workerCount(total, query.workers, Math.max(1, availableParallelism())));
    const jobs = jobsFor(file, query, ranges);
    const progress = new SegmentProgress(
      ranges.map((range) => range.endByte - range.startByte),
      total,
    );
    const onHits = (message: Extract<SearchWorkerMessage, { type: "hits" }>, control: WorkerControl): void => {
      const { workerId, lines, cols, lens, count } = message;
      store.appendBatch(workerId, { lines, cols, lens, count });
      listener.onCount(store.count);
      if (store.count < maxHits) return;
      // Enough: keep what is there and stop reading the file.
      store.truncated = true;
      control.stopAll();
    };
    await runWorkers<SearchJob, SearchWorkerMessage>(
      this.script,
      jobs,
      (message, i, control) => {
        if (store.truncated) return;
        if (message.type === "hits") onHits(message, control);
        else if (message.type === "progress") {
          progress.update(i, message.bytesProcessed);
          if (progress.due(Date.now())) listener.onProgress(progress.bytesDone(), total);
        } else if (message.type === "done") {
          progress.complete(i);
          listener.onProgress(progress.bytesDone(), total);
          control.resolve();
        } else control.reject(new Error(`Worker #${i}: ${message.message}`));
      },
      abort,
    );
    if (!store.truncated) listener.onProgress(total, total);
    return sealed(store);
  }
}

function sealed(store: HitStore): HitStore {
  store.seal();
  return store;
}

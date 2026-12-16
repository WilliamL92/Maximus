import { stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { HitPick, PickedHits, SearchedFile, SearchEngine, SearchListener } from "../../application/ports/SearchEngine";
import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { splitByAnchors, workerCount } from "../../domain/index/worker-plan";
import { SegmentProgress } from "../../domain/progress/SegmentProgress";
import { HitCounts } from "../../domain/search/HitCounts";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { searchJobs } from "./search-jobs";
import { PickedBatch, SearchWorkerMessage } from "./worker-jobs";
import { WorkerPool } from "./WorkerPool";

/** Never past what the index describes: the file may have grown since, and
 *  line numbers there would mean nothing. */
async function extentOf(file: SearchedFile, abort: AbortFlag): Promise<number> {
  const { size } = await stat(file.path);
  if (abort.aborted) throw new AbortError();
  const eof = file.index.eofOffset;
  return eof > 0 ? Math.min(size, eof) : size;
}

function hitsOf(batch: PickedBatch | undefined): PickedHits {
  if (!batch) return { before: 0, hits: [] };
  const hits = [];
  for (let k = 0; k < batch.count; k++) hits.push({ line: batch.lines[k], col: batch.cols[k], length: batch.lens[k] });
  return { before: batch.before, hits };
}

/** Counts with one worker per range of index anchors: each knows the number
 *  of its first line and which block a hit falls in, and sends back one
 *  count per anchor, never the hits. A pick reads its blocks again with
 *  one worker. */
export class WorkerSearchEngine implements SearchEngine {
  constructor(private readonly pool: WorkerPool) {}

  async count(file: SearchedFile, query: SearchQuery & { workers: number }, listener: SearchListener, abort: AbortFlag): Promise<HitCounts> {
    const { index } = file;
    const generation = index.generation;
    const blocks = new Float64Array(index.anchorOffsets.length);
    const total = query.query ? await extentOf(file, abort) : 0;
    if (total > 0) await this.countInto(blocks, { file, query, total }, listener, abort);
    return new HitCounts(blocks, generation);
  }

  private async countInto(
    blocks: Float64Array,
    { file, query, total }: { file: SearchedFile; query: SearchQuery & { workers: number }; total: number },
    listener: SearchListener,
    abort: AbortFlag,
  ): Promise<void> {
    const { index } = file;
    const ranges = splitByAnchors(index, total, workerCount(total, query.workers, Math.max(1, availableParallelism())));
    const firsts = ranges.map((range) => index.anchorIndexForOffset(range.startByte));
    const found = ranges.map(() => 0);
    let sum = 0;
    const progress = new SegmentProgress(
      ranges.map((range) => range.endByte - range.startByte),
      total,
    );
    await this.pool.run<SearchWorkerMessage>(
      searchJobs(file, query, ranges),
      (message, i, control) => {
        if (message.type === "progress") {
          sum += message.found - found[i];
          found[i] = message.found;
          listener.onCount(sum);
          progress.update(i, message.bytesProcessed);
          if (progress.due(Date.now())) listener.onProgress(progress.bytesDone(), total);
        } else if (message.type === "done") {
          if (message.blocks) blocks.set(message.blocks, firsts[i]);
          progress.complete(i);
          listener.onProgress(progress.bytesDone(), total);
          control.resolve();
        } else control.reject(new Error(`Worker #${i}: ${message.message}`));
      },
      abort,
    );
    listener.onProgress(total, total);
  }

  async pick(file: SearchedFile, query: SearchQuery, pick: HitPick, abort: AbortFlag): Promise<PickedHits> {
    const { index } = file;
    const { blocks, ...wanted } = pick;
    const total = query.query ? await extentOf(file, abort) : 0;
    const next = blocks.last + 1;
    const startByte = index.anchorOffsets[blocks.first];
    const endByte = next < index.anchorOffsets.length ? Math.min(total, index.anchorOffsets[next]) : total;
    if (!(endByte > startByte)) return { before: 0, hits: [] };
    const range = { startByte, endByte, startLine: index.anchorLines[blocks.first] };
    let picked: PickedBatch | undefined;
    await this.pool.run<SearchWorkerMessage>(
      searchJobs(file, query, [range], wanted),
      (message, _i, control) => {
        if (message.type === "done") {
          picked = message.picked;
          control.resolve();
        } else if (message.type === "error") control.reject(new Error(message.message));
      },
      abort,
    );
    return hitsOf(picked);
  }
}

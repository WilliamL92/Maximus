import { stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { IndexBuilder, IndexProgress } from "../../application/ports/IndexBuilder";
import { mergeLineStarts, SegmentLineStarts } from "../../domain/index/merge-line-starts";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { splitBytes, workerCount } from "../../domain/index/worker-plan";
import { SegmentProgress } from "../../domain/progress/SegmentProgress";
import { runWorkers } from "./run-workers";
import { IndexJob, IndexWorkerMessage } from "./worker-jobs";

const bytesPerLineGuess = 80;

/** Indexes a file with one worker per share of its bytes; each returns the
 *  line starts it found and the main thread keeps one per `step` lines. */
export class WorkerIndexBuilder implements IndexBuilder {
  constructor(private readonly script = join(__dirname, "index-worker.js")) {}

  async build(
    filePath: string,
    index: SparseLineIndex,
    workers: number,
    onProgress?: (progress: IndexProgress) => void,
  ): Promise<void> {
    const { size } = await stat(filePath);
    index.totalBytes = size;
    if (size === 0) {
      index.totalLines = 0;
      onProgress?.({ bytesRead: 0, totalBytes: 0, linesIndexed: 0 });
      return;
    }
    const ranges = splitBytes(size, workerCount(size, workers, Math.max(1, availableParallelism())));
    // A guess for the workers' first allocation and the progress line count.
    const estimatedLines = Math.max(1024, Math.ceil(size / bytesPerLineGuess));
    const progress = new SegmentProgress(ranges.map((range) => range.endByte - range.startByte), size);
    const segments: SegmentLineStarts[] = ranges.map(() => ({ count: 0, lineStarts: new Float64Array(0) }));
    let lastByte = 0;
    const jobs: IndexJob[] = ranges.map((range, workerId) => ({
      filePath,
      ...range,
      workerId,
      estimatedLines: Math.ceil(estimatedLines / ranges.length),
    }));
    await runWorkers<IndexJob, IndexWorkerMessage>(this.script, jobs, (message, i, control) => {
      if (message.type === "progress") {
        progress.update(i, message.bytesProcessed);
        if (!onProgress || !progress.due(Date.now())) return;
        const bytesRead = progress.bytesDone();
        onProgress({ bytesRead, totalBytes: size, linesIndexed: Math.floor((bytesRead / size) * estimatedLines) });
      } else if (message.type === "done") {
        segments[i] = { count: message.count, lineStarts: message.lineStarts };
        if (i === ranges.length - 1) lastByte = message.lastByte;
        progress.complete(i);
        control.resolve();
      } else {
        control.reject(new Error(`IndexWorker #${i}: ${message.message}`));
      }
    });
    mergeLineStarts(index, segments, lastByte, size);
    onProgress?.({ bytesRead: size, totalBytes: size, linesIndexed: index.totalLines });
  }
}

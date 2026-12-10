import { stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { IndexBuilder, IndexProgress } from "../../application/ports/IndexBuilder";
import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { mergeAnchors, SegmentAnchors } from "../../domain/index/merge-anchors";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { splitBytes, workerCount } from "../../domain/index/worker-plan";
import { SegmentProgress } from "../../domain/progress/SegmentProgress";
import { runWorkers } from "./run-workers";
import { IndexJob, IndexWorkerMessage } from "./worker-jobs";

const bytesPerLineGuess = 80;

/** Indexes a file with one worker per share of its bytes; each returns an
 *  anchor every `step` line feeds of its share. The index is only touched
 *  at the end, so it stays as it was when the build fails or is aborted. */
export class WorkerIndexBuilder implements IndexBuilder {
  constructor(private readonly script = join(__dirname, "index-worker.js")) {}

  async build(
    filePath: string,
    index: SparseLineIndex,
    options: { workers: unknown; abort?: AbortFlag },
    onProgress?: (progress: IndexProgress) => void,
  ): Promise<void> {
    const { size } = await stat(filePath);
    if (options.abort?.aborted) throw new AbortError();
    if (size === 0) {
      index.reset();
      onProgress?.({ bytesRead: 0, totalBytes: 0, linesIndexed: 0 });
      return;
    }
    const ranges = splitBytes(size, workerCount(size, options.workers, Math.max(1, availableParallelism())));
    // Only to extrapolate the line count shown while the scan runs.
    const estimatedLines = Math.max(1024, Math.ceil(size / bytesPerLineGuess));
    const progress = new SegmentProgress(ranges.map((range) => range.endByte - range.startByte), size);
    const segments: SegmentAnchors[] = ranges.map(() => ({ count: 0, anchors: new Float64Array(0) }));
    let lastByte = 0;
    const jobs: IndexJob[] = ranges.map((range, workerId) => ({ filePath, ...range, workerId, step: index.step }));
    const onMessage = (message: IndexWorkerMessage, i: number, control: { resolve(): void; reject(error: unknown): void }) => {
      if (message.type === "progress") {
        progress.update(i, message.bytesProcessed);
        if (!onProgress || !progress.due(Date.now())) return;
        const bytesRead = progress.bytesDone();
        onProgress({ bytesRead, totalBytes: size, linesIndexed: Math.floor((bytesRead / size) * estimatedLines) });
      } else if (message.type === "done") {
        segments[i] = { count: message.count, anchors: message.anchors };
        if (i === ranges.length - 1) lastByte = message.lastByte;
        progress.complete(i);
        control.resolve();
      } else {
        control.reject(new Error(`IndexWorker #${i}: ${message.message}`));
      }
    };
    await runWorkers<IndexJob, IndexWorkerMessage>(this.script, jobs, onMessage, options.abort);
    index.install({ ...mergeAnchors(segments, index.step, size), size, endsWithNewline: lastByte === 0x0a });
    onProgress?.({ bytesRead: size, totalBytes: size, linesIndexed: index.totalLines });
  }
}

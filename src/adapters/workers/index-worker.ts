import { open } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import { chunkBytes } from "./scan-range";
import { errorText, IndexJob, IndexWorkerMessage } from "./worker-jobs";

const job = workerData as IndexJob;

function post(message: IndexWorkerMessage, transfer: ArrayBuffer[] = []): void {
  parentPort?.postMessage(message, transfer);
}

/** The start of every line whose line feed lies in the segment, in a
 *  buffer that doubles when full. */
class LineStarts {
  private starts: Float64Array<ArrayBuffer>;
  count = 0;

  constructor(estimate: number) {
    this.starts = new Float64Array(Math.max(64, estimate | 0));
  }

  push(offset: number): void {
    if (this.count >= this.starts.length) {
      const grown = new Float64Array(this.starts.length * 2);
      grown.set(this.starts);
      this.starts = grown;
    }
    this.starts[this.count++] = offset;
  }

  trimmed(): Float64Array<ArrayBuffer> {
    return this.starts.slice(0, this.count);
  }
}

/** A line feed is one byte that never occurs inside a UTF-8 character, so
 *  counting needs no alignment on line boundaries. */
async function index(): Promise<void> {
  const file = await open(job.filePath, "r");
  try {
    const starts = new LineStarts(job.estimatedLines);
    const buffer = Buffer.allocUnsafe(Math.min(chunkBytes, job.endByte - job.startByte));
    let lastByte = 0;
    let position = job.startByte;
    while (position < job.endByte) {
      const want = Math.min(buffer.length, job.endByte - position);
      const { bytesRead } = await file.read(buffer, 0, want, position);
      if (bytesRead === 0) break;
      for (let i = 0; i < bytesRead; i++) if (buffer[i] === 0x0a) starts.push(position + i + 1);
      lastByte = buffer[bytesRead - 1];
      position += bytesRead;
      post({ type: "progress", bytesProcessed: position - job.startByte });
    }
    const lineStarts = starts.trimmed();
    post({ type: "done", count: starts.count, lastByte, lineStarts }, [lineStarts.buffer]);
  } finally {
    await file.close();
  }
}

index().catch((error: unknown) => post({ type: "error", message: errorText(error) }));

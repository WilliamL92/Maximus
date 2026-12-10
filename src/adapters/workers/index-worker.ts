import { closeSync, openSync, readSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { AnchorScanner } from "../bytes/AnchorScanner";
import { ScanBuffer } from "../bytes/ScanBuffer";
import { chunkBytes } from "./scan-range";
import { errorText, IndexJob, IndexWorkerMessage } from "./worker-jobs";

const job = workerData as IndexJob;

function post(message: IndexWorkerMessage, transfer: ArrayBuffer[] = []): void {
  parentPort?.postMessage(message, transfer);
}

/** Counts the line feeds of the share and keeps one anchor every `step`
 *  of them: a line feed is one byte that never occurs inside a UTF-8
 *  character, so no alignment on lines is needed. Memory: one reused
 *  4 MB buffer and one number per `step` lines (recording every line start
 *  took 8 bytes a line, ~10 GB for a 100 GB log). The reads are
 *  synchronous on purpose: this thread does nothing else, and libuv's pool
 *  of 4 threads stays free for the extension host. */
function index(): void {
  const descriptor = openSync(job.filePath, "r");
  try {
    const buffer = new ScanBuffer(Math.min(chunkBytes, job.endByte - job.startByte));
    const scanner = new AnchorScanner(job.step);
    let lastByte = 0;
    let position = job.startByte;
    while (position < job.endByte) {
      const bytesRead = readSync(descriptor, buffer.bytes, 0, Math.min(buffer.bytes.length, job.endByte - position), position);
      if (bytesRead === 0) break;
      scanner.scan(buffer, 0, bytesRead, position);
      lastByte = buffer.bytes[bytesRead - 1];
      position += bytesRead;
      post({ type: "progress", bytesProcessed: position - job.startByte });
    }
    const anchors = Float64Array.from(scanner.anchors);
    post({ type: "done", count: scanner.count, lastByte, anchors }, [anchors.buffer]);
  } finally {
    closeSync(descriptor);
  }
}

try {
  index();
} catch (error) {
  post({ type: "error", message: errorText(error) });
}

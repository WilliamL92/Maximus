import { closeSync, openSync, readSync } from "node:fs";
import { AnchorScanner } from "../bytes/AnchorScanner";
import { chunkBytes } from "./scan-range";
import { threadBuffer } from "./thread-buffers";
import { IndexJob, JobChannel, JobResult } from "./worker-jobs";

/** Counts the line feeds of the share and keeps one anchor every `step`
 *  of them: a line feed is one byte that never occurs inside a UTF-8
 *  character, so no alignment on lines is needed. Memory: one 4 MB buffer
 *  and one number per `step` lines (recording every line start took 8
 *  bytes a line, ~10 GB for a 100 GB log). */
export function runIndexJob(job: IndexJob, channel: JobChannel): JobResult {
  const descriptor = openSync(job.filePath, "r");
  try {
    const buffer = threadBuffer("read", Math.min(chunkBytes, job.endByte - job.startByte));
    const scanner = new AnchorScanner(job.step);
    let lastByte = 0;
    let position = job.startByte;
    while (position < job.endByte) {
      channel.stop.check();
      const bytesRead = readSync(descriptor, buffer.bytes, 0, Math.min(buffer.bytes.length, job.endByte - position), position);
      if (bytesRead === 0) break;
      scanner.scan(buffer, 0, bytesRead, position);
      lastByte = buffer.bytes[bytesRead - 1];
      position += bytesRead;
      channel.post({ type: "progress", bytesProcessed: position - job.startByte });
    }
    const anchors = Float64Array.from(scanner.anchors);
    return { message: { type: "done", count: scanner.count, lastByte, anchors }, transfer: [anchors.buffer] };
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Indexing worker thread. Scans the `[startByte, endByte)` range of the
 * file and returns:
 *   - count      : number of `\n` in the range;
 *   - anchors    : transferable Float64Array with the byte offset of the
 *                  line that starts after the `step`-th, `2*step`-th, ...
 *                  newline *of this range*;
 *   - lastNlEnd  : offset just after the last `\n` of the range (-1 if the
 *                  range holds none);
 *   - lastByte   : last byte read (trailing-line detection on the final
 *                  range).
 *
 * Ranges are NOT aligned on line boundaries — `\n` is a single byte that
 * never occurs inside a multi-byte UTF-8 sequence, so counting per byte
 * range is exact. The main thread turns "k-th newline of range i" into a
 * global line number by adding the newline counts of the ranges before it.
 *
 * Memory: one reusable 4 MB buffer plus one number per `step` lines. (The
 * previous implementation recorded *every* line start: 8 bytes per line,
 * i.e. ~10 GB for a 100 GB log.)
 *
 * I/O is synchronous on purpose: this thread does nothing else, and it
 * keeps the process-wide libuv thread pool (4 threads by default) free for
 * the extension host — scrolling stays responsive while indexing.
 */
import { parentPort, workerData } from 'worker_threads';
import * as fs from 'fs';
import { ScanBuffer, scanForAnchors, AnchorScanState } from './byteScan';

interface WorkerInput {
  filePath: string;
  startByte: number;
  endByte: number;
  workerId: number;
  step: number;
}

const data = workerData as WorkerInput;
const port = parentPort!;
const CHUNK = 1 << 22; // 4 MB

function run(): void {
  // File descriptors opened in a worker are tracked by Node and closed when
  // the worker exits or is terminated, so an abort never leaks a handle.
  const fd = fs.openSync(data.filePath, 'r');
  try {
    const sb = new ScanBuffer(CHUNK);
    const anchors: number[] = [];
    const state: AnchorScanState = { count: 0, untilAnchor: data.step, lastNlEnd: -1 };
    let lastByte = 0;
    let pos = data.startByte;

    while (pos < data.endByte) {
      const want = Math.min(CHUNK, data.endByte - pos);
      const bytesRead = fs.readSync(fd, sb.bytes, 0, want, pos);
      if (bytesRead === 0) break;
      scanForAnchors(sb, 0, bytesRead, pos, data.step, state, anchors);
      lastByte = sb.bytes[bytesRead - 1];
      pos += bytesRead;
      // Progress: 1 event per chunk (the parent throttles to 80 ms).
      port.postMessage({ type: 'progress', workerId: data.workerId, bytesProcessed: pos - data.startByte });
    }

    const out = Float64Array.from(anchors);
    port.postMessage(
      {
        type: 'done',
        workerId: data.workerId,
        count: state.count,
        lastNlEnd: state.lastNlEnd,
        lastByte,
        bytesScanned: pos - data.startByte,
        anchors: out,
      },
      [out.buffer]
    );
  } finally {
    fs.closeSync(fd);
  }
}

try {
  run();
} catch (e: any) {
  port.postMessage({ type: 'error', workerId: data.workerId, message: e?.message ?? String(e) });
}

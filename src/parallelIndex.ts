import * as path from 'path';
import * as fs from 'fs';
import { Worker } from 'worker_threads';
import { SparseLineIndex, IndexProgress } from './lineIndex';
import { AbortError, AbortFlag, resolveWorkerCount } from './parallelism';

/**
 * Builds the sparse index of a file in parallel. N workers split the
 * bytes into equal shares; each one counts the `\n` of its share and
 * returns one anchor (byte offset of a line start) every `step` newlines
 * *of its own share*. The main thread only has to add, to each share, the
 * number of newlines found in the shares before it: "k-th newline of share
 * i" becomes a global line number.
 *
 * Memory: O(lines / step) end to end — the workers never record every
 * line start, so a file with billions of lines indexes in a few MB.
 * Main-thread work: O(lines / step) to concatenate the anchors.
 *
 * The index object is only touched at the very end (`install`), so it
 * stays consistent if the build fails or is aborted.
 */
export async function parallelBuildIndex(
  index: SparseLineIndex,
  opts: { workers?: number },
  onProgress?: (p: IndexProgress) => void,
  abort?: AbortFlag
): Promise<void> {
  const filePath = index.filePath;
  const stat = await fs.promises.stat(filePath);
  const size = stat.size;
  if (abort?.aborted) throw new AbortError();
  if (size === 0) {
    index.install([0], [0], 0, 0, false);
    if (onProgress) onProgress({ bytesRead: 0, totalBytes: 0, linesIndexed: 0 });
    return;
  }

  const nWorkers = resolveWorkerCount(opts.workers, size);
  const step = index.step;

  // Strict byte-based splitting (no need to align on \n: a `\n` is a
  // single byte, so local counting is exact).
  const ranges: Array<{ startByte: number; endByte: number }> = [];
  const targetSize = Math.ceil(size / nWorkers);
  for (let i = 0; i < nWorkers; i++) {
    const startByte = i * targetSize;
    const endByte = i === nWorkers - 1 ? size : Math.min(size, (i + 1) * targetSize);
    if (endByte > startByte) ranges.push({ startByte, endByte });
  }

  // Only used to extrapolate `linesIndexed` while the scan is running.
  const estLinesTotal = Math.max(1024, Math.ceil(size / 80));

  const workerPath = path.join(__dirname, 'indexWorker.js');
  const workers: Worker[] = [];
  const counts = new Array<number>(ranges.length).fill(0);
  const anchorsArr = new Array<Float64Array | null>(ranges.length).fill(null);
  let lastByte = 0;
  const perWorkerProgress = new Array<number>(ranges.length).fill(0);
  let lastReport = 0;

  const terminateAll = () => {
    for (const w of workers) w.terminate().catch(() => undefined);
  };
  const unsubscribe = abort ? abort.onAbort(terminateAll) : undefined;

  const promises = ranges.map((range, i) => new Promise<void>((resolve, reject) => {
    let settled = false;
    const w = new Worker(workerPath, {
      workerData: {
        filePath,
        startByte: range.startByte,
        endByte: range.endByte,
        workerId: i,
        step,
      },
    });
    workers.push(w);
    w.on('message', (msg: any) => {
      if (msg.type === 'progress') {
        const segLen = range.endByte - range.startByte;
        perWorkerProgress[i] = Math.max(0, Math.min(segLen, msg.bytesProcessed));
        if (onProgress && Date.now() - lastReport > 80) {
          lastReport = Date.now();
          let sum = 0;
          for (let k = 0; k < perWorkerProgress.length; k++) sum += perWorkerProgress[k];
          // linesIndexed unknown during the race → we extrapolate from
          // the fraction of bytes processed * estimated total lines.
          onProgress({
            bytesRead: Math.min(size, sum),
            totalBytes: size,
            linesIndexed: Math.floor((sum / size) * estLinesTotal),
          });
        }
      } else if (msg.type === 'done') {
        counts[i] = msg.count;
        anchorsArr[i] = msg.anchors as Float64Array;
        if (i === ranges.length - 1) lastByte = msg.lastByte;
        perWorkerProgress[i] = range.endByte - range.startByte;
        settled = true;
        resolve();
      } else if (msg.type === 'error') {
        settled = true;
        reject(new Error(`IndexWorker #${i}: ${msg.message}`));
      }
    });
    w.on('error', (e) => { settled = true; reject(e); });
    // A worker that exits without having reported (terminated on abort,
    // crashed, killed) must never leave this promise pending.
    w.on('exit', (code) => {
      if (settled) return;
      settled = true;
      reject(abort?.aborted ? new AbortError() : new Error(`IndexWorker #${i} exited unexpectedly (code ${code})`));
    });
  }));

  try {
    await Promise.all(promises);
  } catch (e) {
    terminateAll();
    throw abort?.aborted ? new AbortError() : e;
  } finally {
    if (unsubscribe) unsubscribe();
    // Wait for the threads to be really gone: their file descriptors are
    // released at that point (matters on Windows, where an open handle
    // blocks a later rename of the file).
    await Promise.all(workers.map((w) => w.terminate().catch(() => undefined)));
  }
  if (abort?.aborted) throw new AbortError();

  // ---- Merge. After `k` newlines of the whole file we are at the start
  // of line `k`; a worker anchor is "the offset just after the (j*step)-th
  // newline of my share", so its line number is base + j*step where base
  // is the number of newlines in the shares before it.
  let totalAnchors = 1;
  for (const a of anchorsArr) totalAnchors += a ? a.length : 0;
  const anchorLines: number[] = new Array(totalAnchors);
  const anchorOffsets: number[] = new Array(totalAnchors);
  anchorLines[0] = 0;
  anchorOffsets[0] = 0;
  let out = 1;
  let base = 0;
  for (let i = 0; i < ranges.length; i++) {
    const arr = anchorsArr[i]!;
    for (let j = 0; j < arr.length; j++) {
      const off = arr[j];
      // A newline that is the very last byte of the file starts no line.
      if (off >= size) break;
      anchorLines[out] = base + (j + 1) * step;
      anchorOffsets[out] = off;
      out++;
    }
    base += counts[i];
    anchorsArr[i] = null;
  }
  anchorLines.length = out;
  anchorOffsets.length = out;

  index.install(anchorLines, anchorOffsets, base, size, lastByte === 0x0a);
  if (onProgress) onProgress({ bytesRead: size, totalBytes: size, linesIndexed: index.totalLines });
}

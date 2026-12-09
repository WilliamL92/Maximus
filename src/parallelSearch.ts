import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { Worker } from 'worker_threads';
import { SparseLineIndex } from './lineIndex';
import { SearchOptions } from './search';
import { HitStore } from './hitStore';
import { AbortError, AbortFlag, resolveWorkerCount } from './parallelism';

/**
 * Parallel search across N workers. Each worker processes a byte range
 * [startByte, endByte) that starts on a line start, and receives
 * `startLine` (taken by the main thread from the sparse index) so it can
 * emit hits with absolute line numbers.
 *
 * Workers return their hits in file order (within their range): since
 * ranges are disjoint and ordered, the HitStore — which files the batches
 * per worker — ends up globally sorted by (line, column) without any
 * merge step.
 *
 * Worker count selection:
 *   - 0 (default) or < 0  -> auto = os.availableParallelism()
 *   - >= 1                -> capped at os.availableParallelism()
 * For small files (< 16 MB) we fall back to a single worker to avoid the
 * spawn cost.
 */
export interface ParallelSearchOptions extends SearchOptions {
  workers?: number;
  /**
   * Stop the search once this many hits are stored; the returned store is
   * then flagged `truncated`. Defaults to `defaultMaxHits()`.
   */
  maxHits?: number;
}

/** Either an `AbortFlag` (workers are terminated at once) or a bare flag
 *  object that is polled whenever a worker reports. */
export type SearchAbort = AbortFlag | { aborted: boolean };

/**
 * Default cap on the number of stored hits: 10 bytes per hit may use at
 * most ~1/8 of the machine's RAM, within [16 M, 268 M] hits. Without a cap
 * a pattern like `e` on a 100 GB file would exhaust the memory of the
 * extension host.
 */
export function defaultMaxHits(): number {
  const byRam = Math.floor(os.totalmem() / 80);
  return Math.max(1 << 24, Math.min(1 << 28, byRam));
}

interface SearchRange {
  startByte: number;
  endByte: number;
  startLine: number;
  /** Upper bound of the line numbers of the range. */
  endLine: number;
}

export async function parallelSearch(
  filePath: string,
  index: SparseLineIndex,
  opts: ParallelSearchOptions,
  onCount?: (totalSoFar: number) => void,
  onProgress?: (bytesRead: number, totalBytes: number) => void,
  abort?: SearchAbort
): Promise<HitStore> {
  const store = new HitStore();
  if (!opts.query) { store.seal(); return store; }
  const stat = await fs.promises.stat(filePath);
  // Never read past what the index describes: line numbers beyond it would
  // be meaningless (the file grew since it was indexed).
  const totalBytes = index.eofOffset > 0 ? Math.min(stat.size, index.eofOffset) : stat.size;
  if (totalBytes === 0) { store.seal(); return store; }
  if (abort?.aborted) throw new AbortError();

  // Encode the pattern and validate the regex once on the main thread
  // (compilation only — the pattern is never *executed* here).
  const needle = Buffer.from(opts.query, 'utf8');
  let regexSource: string | undefined;
  let regexFlags: string | undefined;
  if (opts.isRegex) {
    let q = opts.query;
    if (opts.wholeWord) q = `\\b(?:${q})\\b`;
    regexSource = q;
    regexFlags = 'g' + (opts.caseSensitive ? '' : 'i');
    // Validation: if the regex is invalid, fail early.
    try { new RegExp(regexSource, regexFlags); }
    catch (e: any) { throw new Error('Invalid regex: ' + e.message); }
  }

  const maxHits = typeof opts.maxHits === 'number' && opts.maxHits >= 1
    ? Math.floor(opts.maxHits)
    : defaultMaxHits();

  const nWorkers = resolveWorkerCount(opts.workers, totalBytes);
  const ranges = splitIntoRanges(index, totalBytes, nWorkers);

  const workerPath = path.join(__dirname, 'searchWorker.js');
  const workers: Worker[] = [];
  const perWorkerProgress = new Array<number>(ranges.length).fill(0);
  let lastReport = 0;
  let capped = false;

  const terminateAll = () => {
    for (const w of workers) w.terminate().catch(() => undefined);
  };
  const flag = abort as AbortFlag | undefined;
  const unsubscribe = flag && typeof flag.onAbort === 'function' ? flag.onAbort(terminateAll) : undefined;

  const reportProgress = (force: boolean) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastReport <= 80) return;
    lastReport = now;
    let sum = 0;
    for (let k = 0; k < perWorkerProgress.length; k++) sum += perWorkerProgress[k];
    onProgress(Math.min(totalBytes, sum), totalBytes);
  };

  const workerPromises = ranges.map((range, i) => new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) reject(err); else resolve();
    };
    const w = new Worker(workerPath, {
      workerData: {
        filePath,
        startByte: range.startByte,
        endByte: range.endByte,
        startLine: range.startLine,
        needle,
        caseInsensitive: !opts.caseSensitive,
        wholeWord: !!opts.wholeWord && !opts.isRegex,
        isRegex: !!opts.isRegex,
        regexSource,
        regexFlags,
        wideLines: range.endLine > 0xffffffff,
        workerId: i,
      },
    });
    workers.push(w);
    w.on('message', (msg: any) => {
      if (capped) return;
      if (abort?.aborted) {
        // Bare flag objects cannot notify us: stop on the next report.
        terminateAll();
        return;
      }
      if (msg.type === 'hits') {
        store.appendBatch(msg.workerId, {
          lines: msg.lines,
          cols: msg.cols,
          lens: msg.lens,
          count: msg.count,
        });
        if (onCount) onCount(store.count);
        if (store.count >= maxHits) {
          // Enough: keep what we have and stop reading the file.
          capped = true;
          store.truncated = true;
          terminateAll();
        }
      } else if (msg.type === 'progress') {
        // The worker sends us the absolute number of bytes processed in its
        // range. We clamp and aggregate.
        const segLen = range.endByte - range.startByte;
        perWorkerProgress[i] = Math.max(0, Math.min(segLen, msg.bytesProcessed));
        reportProgress(false);
      } else if (msg.type === 'done') {
        perWorkerProgress[i] = range.endByte - range.startByte;
        reportProgress(true);
        finish();
      } else if (msg.type === 'error') {
        finish(new Error(`Worker #${i}: ${msg.message}`));
      }
    });
    w.on('error', (e) => finish(e));
    // A worker that exits without having reported (terminated on abort or
    // when the hit limit is reached, crashed, killed) must never leave
    // this promise pending.
    w.on('exit', (code) => {
      if (capped) finish();
      else if (abort?.aborted) finish(new AbortError());
      else finish(new Error(`Search worker #${i} exited unexpectedly (code ${code})`));
    });
  }));

  try {
    await Promise.all(workerPromises);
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
  if (onProgress && !capped) onProgress(totalBytes, totalBytes);
  store.seal();
  return store;
}

/**
 * Splits `[0, totalBytes)` into at most `n` ranges of similar *byte* size
 * whose boundaries are anchors of the sparse index: an anchor is by
 * construction the first byte of a known line, so every range starts on a
 * line start with an EXACT line number — no need to re-scan to align.
 */
function splitIntoRanges(index: SparseLineIndex, totalBytes: number, n: number): SearchRange[] {
  const lines = index.anchorLines;
  const offsets = index.anchorOffsets;
  // Anchor indices where a range starts. The first range starts at (0, 0).
  const cuts: number[] = [0];
  if (n > 1 && offsets.length > 1) {
    for (let i = 1; i < n; i++) {
      const target = Math.floor((totalBytes / n) * i);
      const a = index.anchorIndexForOffset(target);
      if (a > cuts[cuts.length - 1] && offsets[a] < totalBytes) cuts.push(a);
    }
  }
  const ranges: SearchRange[] = [];
  for (let k = 0; k < cuts.length; k++) {
    const last = k === cuts.length - 1;
    const startByte = offsets[cuts[k]];
    const endByte = last ? totalBytes : offsets[cuts[k + 1]];
    if (endByte <= startByte) continue;
    ranges.push({
      startByte,
      endByte,
      startLine: lines[cuts[k]],
      // Every line holds at least one byte, except possibly the last one.
      endLine: last ? lines[cuts[k]] + (endByte - startByte) + 1 : lines[cuts[k + 1]],
    });
  }
  return ranges;
}

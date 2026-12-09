/**
 * HitStore: compact storage of search results in typed arrays.
 *
 * Per hit: 4 bytes (line) + 4 bytes (column) + 2 bytes (length) = 10 bytes.
 * For 17M hits that is ≈ 170 MB (vs ~1.4 GB with classic JS objects).
 *
 * Hits are globally SORTED by (line, column) because the search workers
 * process disjoint, ordered byte ranges of the file and each one reports
 * its hits in file order.
 *
 * Storage: the batches posted by the workers (transferred buffers) are
 * kept exactly as they arrive — no copy while the search runs, and none
 * afterwards either: `seal()` only builds a small directory (one entry per
 * batch) that lets every query binary-search first the batch, then inside
 * it. Sealing 100 M hits therefore costs microseconds and no extra memory.
 */
const CHUNK_HITS = 1 << 14; // 16384 hits / batch = 160 KB

/** Hits returned by one `hitsInRange` call at most (a webview only ever
 *  needs the hits of the lines it displays). */
export const MAX_HITS_PER_QUERY = 50_000;

export interface HitChunk {
  /** 0-based line numbers. `Float64Array` only for files with more than
   *  2^32 lines. */
  lines: Uint32Array | Float64Array;
  /** Column, in UTF-16 code units from the start of the line. */
  cols: Uint32Array;
  /** Match length in UTF-16 code units, clamped to 65535. */
  lens: Uint16Array;
  count: number; // number of hits filled in this chunk
}

export interface Hit {
  line: number;
  column: number;
  length: number;
  index: number;
}

export class HitStore {
  /** chunks per workerId, in arrival order for each worker */
  private perWorker: HitChunk[][] = [];
  private _count = 0;
  private _sealed = false;

  /** After seal(): every non-empty chunk in global order… */
  private chunks: HitChunk[] = [];
  /** …and the global index of its first hit (`starts[chunks.length]` = count). */
  private starts: number[] = [0];

  /** true when the search was stopped early because the hit limit was
   *  reached: the store then holds only a part of the matches. */
  public truncated = false;

  get count(): number { return this._count; }
  get sealed(): boolean { return this._sealed; }

  /**
   * Receives a batch already encoded as typed arrays from a worker.
   * No copy: we keep the transferred buffers as-is.
   */
  appendBatch(workerId: number, chunk: HitChunk): void {
    if (this._sealed || !(chunk.count > 0)) return;
    if (!this.perWorker[workerId]) this.perWorker[workerId] = [];
    this.perWorker[workerId].push(chunk);
    this._count += chunk.count;
  }

  /**
   * Freezes the store and makes it searchable. Call once the search is
   * finished. Workers are assumed to be indexed 0..N-1 in the order of
   * their byte ranges (and therefore line numbers).
   */
  seal(): void {
    if (this._sealed) return;
    const chunks: HitChunk[] = [];
    const starts: number[] = [];
    let off = 0;
    for (let w = 0; w < this.perWorker.length; w++) {
      const list = this.perWorker[w];
      if (!list) continue;
      for (const c of list) {
        starts.push(off);
        chunks.push(c);
        off += c.count;
      }
    }
    starts.push(off);
    this.chunks = chunks;
    this.starts = starts;
    this.perWorker = [];
    this._count = off;
    this._sealed = true;
  }

  /** Index of the chunk holding global hit `index` (0 <= index < count). */
  private chunkOf(index: number): number {
    const starts = this.starts;
    let lo = 0;
    let hi = this.chunks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (starts[mid] <= index) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /**
   * Number of hits located before `(line, col)` in (line, column) order —
   * hits exactly at `(line, col)` are counted too when `inclusive`.
   */
  private countBefore(line: number, col: number, inclusive: boolean): number {
    const chunks = this.chunks;
    // First chunk whose last hit is not "before".
    let lo = 0;
    let hi = chunks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const c = chunks[mid];
      const k = c.count - 1;
      const l = c.lines[k];
      if (l < line || (l === line && (inclusive ? c.cols[k] <= col : c.cols[k] < col))) lo = mid + 1;
      else hi = mid;
    }
    if (lo === chunks.length) return this._count;
    const c = chunks[lo];
    const lines = c.lines;
    const cols = c.cols;
    let a = 0;
    let z = c.count;
    while (a < z) {
      const mid = (a + z) >>> 1;
      const l = lines[mid];
      if (l < line || (l === line && (inclusive ? cols[mid] <= col : cols[mid] < col))) a = mid + 1;
      else z = mid;
    }
    return this.starts[lo] + a;
  }

  /**
   * Indices [first, last] (inclusive) of hits within the line range
   * [lineFrom, lineTo] (inclusive). Returns [-1,-1] if empty.
   */
  rangeIndices(lineFrom: number, lineTo: number): [number, number] {
    if (!this._sealed || this._count === 0 || !(lineTo >= lineFrom)) return [-1, -1];
    const first = this.countBefore(lineFrom, 0, false);
    if (first >= this._count) return [-1, -1];
    const end = this.countBefore(lineTo + 1, 0, false);
    if (end <= first) return [-1, -1];
    return [first, end - 1];
  }

  /** Hits within a line range, in JSON-friendly form (at most `max`). */
  hitsInRange(lineFrom: number, lineTo: number, max: number = MAX_HITS_PER_QUERY): Hit[] {
    const [a, b] = this.rangeIndices(lineFrom, lineTo);
    if (a < 0) return [];
    const n = Math.min(b - a + 1, Math.max(0, max));
    const out: Hit[] = new Array(n);
    let ci = this.chunkOf(a);
    let k = a - this.starts[ci];
    for (let i = 0; i < n; i++) {
      let c = this.chunks[ci];
      while (k >= c.count) { ci++; k = 0; c = this.chunks[ci]; }
      out[i] = { line: c.lines[k], column: c.cols[k], length: c.lens[k], index: a + i };
      k++;
    }
    return out;
  }

  at(index: number): Hit | null {
    if (!this._sealed || !Number.isInteger(index) || index < 0 || index >= this._count) return null;
    const ci = this.chunkOf(index);
    const c = this.chunks[ci];
    const k = index - this.starts[ci];
    return { line: c.lines[k], column: c.cols[k], length: c.lens[k], index };
  }

  /** First hit with line >= fromLine (or column >= fromCol if same line). */
  firstAtOrAfter(fromLine: number, fromCol: number): number {
    if (!this._sealed || this._count === 0) return -1;
    const i = this.countBefore(fromLine, fromCol, false);
    return i < this._count ? i : -1;
  }

  /** Last hit with line <= toLine (and col <= toCol if same line). */
  lastAtOrBefore(toLine: number, toCol: number): number {
    if (!this._sealed || this._count === 0) return -1;
    return this.countBefore(toLine, toCol, true) - 1;
  }
}

export const HIT_CHUNK_SIZE = CHUNK_HITS;

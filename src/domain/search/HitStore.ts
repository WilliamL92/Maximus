import { HitView } from "../../protocol/HostEvent";

/** A batch of hits a worker transferred, typed arrays kept as they came.
 *  Lines take 64 bits only past 4 billion lines; columns and lengths are
 *  UTF-16 units, lengths capped at 65535. */
export interface HitChunk {
  lines: Uint32Array | Float64Array;
  cols: Uint32Array;
  lens: Uint16Array;
  count: number;
}

/** Hits one query returns at most: a webview only shows its lines' hits. */
const maxHitsPerQuery = 50_000;

/** Search results as typed arrays, 10 bytes a hit instead of an object each:
 *  17 M hits take 170 MB, not 1.4 GB. Workers cover ordered, disjoint byte
 *  ranges and report in file order, so the batches joined by worker are
 *  sorted by line and column. They are kept as they arrived: `seal` only
 *  builds a directory of one entry per batch, in microseconds and with no
 *  copy, and a query searches the batch, then inside it. */
export class HitStore {
  /** The search stopped at the hit limit: the store holds only a part. */
  truncated = false;
  private perWorker: HitChunk[][] = [];
  private total = 0;
  private sealed = false;
  private chunks: HitChunk[] = [];
  /** The index of each batch's first hit; the last entry is the count. */
  private starts: number[] = [0];

  get count(): number {
    return this.total;
  }

  appendBatch(workerId: number, chunk: HitChunk): void {
    if (this.sealed || !(chunk.count > 0)) return;
    (this.perWorker[workerId] ??= []).push(chunk);
    this.total += chunk.count;
  }

  seal(): void {
    if (this.sealed) return;
    let at = 0;
    for (const chunks of this.perWorker) {
      for (const chunk of chunks ?? []) {
        this.starts.push(at);
        this.chunks.push(chunk);
        at += chunk.count;
      }
    }
    this.starts.shift();
    this.starts.push(at);
    this.perWorker = [];
    this.total = at;
    this.sealed = true;
  }

  /** Hits on lines `lineFrom` to `lineTo` included, `max` at most. */
  hitsInRange(lineFrom: number, lineTo: number, max = maxHitsPerQuery): HitView[] {
    if (!this.sealed || this.total === 0 || !(lineTo >= lineFrom)) return [];
    const first = this.countBefore(lineFrom);
    const end = Math.min(this.countBefore(lineTo + 1), first + Math.max(0, max));
    const hits: HitView[] = [];
    let chunk = first < this.total ? this.chunkOf(first) : 0;
    let k = first - this.starts[chunk];
    for (let index = first; index < end; index++, k++) {
      while (k >= this.chunks[chunk].count) {
        chunk++;
        k = 0;
      }
      hits.push(this.view(this.chunks[chunk], k, index));
    }
    return hits;
  }

  at(index: number): HitView | null {
    if (!this.sealed || !Number.isInteger(index) || index < 0 || index >= this.total) return null;
    const chunk = this.chunkOf(index);
    return this.view(this.chunks[chunk], index - this.starts[chunk], index);
  }

  private view(chunk: HitChunk, k: number, index: number): HitView {
    return { line: chunk.lines[k], column: chunk.cols[k], length: chunk.lens[k], index };
  }

  /** The batch holding hit `index`. */
  private chunkOf(index: number): number {
    let low = 0;
    let high = this.chunks.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >>> 1;
      if (this.starts[middle] <= index) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** How many hits lie on lines before `line`. */
  private countBefore(line: number): number {
    const chunks = this.chunks;
    let low = 0;
    let high = chunks.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const chunk = chunks[middle];
      if (chunk.lines[chunk.count - 1] < line) low = middle + 1;
      else high = middle;
    }
    if (low === chunks.length) return this.total;
    const { lines, count } = chunks[low];
    let first = 0;
    let last = count;
    while (first < last) {
      const middle = (first + last) >>> 1;
      if (lines[middle] < line) first = middle + 1;
      else last = middle;
    }
    return this.starts[low] + first;
  }
}

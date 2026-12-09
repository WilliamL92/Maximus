import { HitView } from "../../protocol/HostEvent";

/** A batch of hits a worker transferred, typed arrays kept as they came. */
export interface HitChunk {
  lines: Int32Array;
  cols: Int32Array;
  lens: Int16Array;
  count: number;
}

/** Search results as typed arrays, 10 bytes a hit instead of an object each:
 *  17 M hits take 170 MB, not 1.4 GB. Workers cover ordered, disjoint byte
 *  ranges, so concatenating their chunks by worker keeps hits sorted by
 *  line and column, which `seal` relies on for binary search. */
export class HitStore {
  private perWorker: HitChunk[][] = [];
  private total = 0;
  private lines = new Int32Array(0);
  private cols = new Int32Array(0);
  private lens = new Int16Array(0);
  private sealed = false;

  get count(): number {
    return this.total;
  }

  appendBatch(workerId: number, chunk: HitChunk): void {
    (this.perWorker[workerId] ??= []).push(chunk);
    this.total += chunk.count;
  }

  /** Joins the chunks into three arrays once the search is over. */
  seal(): void {
    if (this.sealed) return;
    this.lines = new Int32Array(this.total);
    this.cols = new Int32Array(this.total);
    this.lens = new Int16Array(this.total);
    let at = 0;
    for (const chunks of this.perWorker) {
      for (const chunk of chunks ?? []) {
        this.lines.set(chunk.lines.subarray(0, chunk.count), at);
        this.cols.set(chunk.cols.subarray(0, chunk.count), at);
        this.lens.set(chunk.lens.subarray(0, chunk.count), at);
        at += chunk.count;
      }
    }
    this.perWorker = [];
    this.sealed = true;
  }

  /** Hits on lines `lineFrom` to `lineTo` included. */
  hitsInRange(lineFrom: number, lineTo: number): HitView[] {
    if (!this.sealed) return [];
    const first = this.firstIndex((line) => line >= lineFrom);
    const end = this.firstIndex((line) => line > lineTo);
    const hits: HitView[] = [];
    for (let i = first; i < end; i++) hits.push(this.view(i));
    return hits;
  }

  at(index: number): HitView | null {
    if (!this.sealed || index < 0 || index >= this.total) return null;
    return this.view(index);
  }

  private view(index: number): HitView {
    return { line: this.lines[index], column: this.cols[index], length: this.lens[index], index };
  }

  /** The first hit whose line satisfies `reached` (lines are sorted). */
  private firstIndex(reached: (line: number) => boolean): number {
    let low = 0;
    let high = this.lines.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (reached(this.lines[middle])) high = middle;
      else low = middle + 1;
    }
    return low;
  }
}

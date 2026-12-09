/**
 * Sorted set of line numbers stored as disjoint, non-adjacent half-open
 * ranges `[start, end)`.
 *
 * Deleting a selection of 40 million lines costs one range instead of 40
 * million Set entries, and every query is O(log ranges). Adjacent single
 * line deletions (the user deleting lines one after the other) collapse
 * into one range automatically.
 */
export class LineRangeSet {
  private starts: number[] = [];
  private ends: number[] = [];
  private _size = 0;

  /** Number of lines in the set. */
  get size(): number { return this._size; }
  /** Number of disjoint ranges. */
  get rangeCount(): number { return this.starts.length; }
  startAt(i: number): number { return this.starts[i]; }
  endAt(i: number): number { return this.ends[i]; }

  clear(): void {
    this.starts = [];
    this.ends = [];
    this._size = 0;
  }

  /** Index of the first range whose end is > `line` (the range containing
   *  `line`, or the next one). Equals `rangeCount` when there is none. */
  lowerBound(line: number): number {
    const ends = this.ends;
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ends[mid] <= line) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  has(line: number): boolean {
    const i = this.lowerBound(line);
    return i < this.starts.length && this.starts[i] <= line;
  }

  add(line: number): void { this.addRange(line, line + 1); }

  /** Union with `[start, end)`. */
  addRange(start: number, end: number): void {
    if (!(end > start)) return;
    const starts = this.starts;
    const ends = this.ends;
    // First range that overlaps or touches [start, end): its end >= start.
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ends[mid] < start) lo = mid + 1; else hi = mid;
    }
    const first = lo;
    // Ranges first..last-1 overlap or touch: their start <= end.
    let last = first;
    let removed = 0;
    let newStart = start;
    let newEnd = end;
    while (last < starts.length && starts[last] <= end) {
      if (starts[last] < newStart) newStart = starts[last];
      if (ends[last] > newEnd) newEnd = ends[last];
      removed += ends[last] - starts[last];
      last++;
    }
    starts.splice(first, last - first, newStart);
    ends.splice(first, last - first, newEnd);
    this._size += (newEnd - newStart) - removed;
  }

  /** Removes one line. Returns whether it was present. */
  delete(line: number): boolean {
    const i = this.lowerBound(line);
    if (i >= this.starts.length || this.starts[i] > line) return false;
    const s = this.starts[i];
    const e = this.ends[i];
    if (e - s === 1) {
      this.starts.splice(i, 1);
      this.ends.splice(i, 1);
    } else if (line === s) {
      this.starts[i] = s + 1;
    } else if (line === e - 1) {
      this.ends[i] = e - 1;
    } else {
      this.ends[i] = line;
      this.starts.splice(i + 1, 0, line + 1);
      this.ends.splice(i + 1, 0, e);
    }
    this._size--;
    return true;
  }

  /** Removes every line of `[start, end)` from the set. */
  removeRange(start: number, end: number): void {
    if (!(end > start)) return;
    let i = this.lowerBound(start);
    while (i < this.starts.length && this.starts[i] < end) {
      const s = this.starts[i];
      const e = this.ends[i];
      const cutStart = Math.max(s, start);
      const cutEnd = Math.min(e, end);
      this._size -= cutEnd - cutStart;
      if (cutStart === s && cutEnd === e) {
        this.starts.splice(i, 1);
        this.ends.splice(i, 1);
      } else if (cutStart === s) {
        this.starts[i] = cutEnd;
        i++;
      } else if (cutEnd === e) {
        this.ends[i] = cutStart;
        i++;
      } else {
        this.ends[i] = cutStart;
        this.starts.splice(i + 1, 0, cutEnd);
        this.ends.splice(i + 1, 0, e);
        i += 2;
      }
    }
  }

  /** Ranges intersected with `[lo, hi)`, as `[start, end)` pairs. */
  clipped(lo: number, hi: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let i = this.lowerBound(lo); i < this.starts.length && this.starts[i] < hi; i++) {
      const s = Math.max(this.starts[i], lo);
      const e = Math.min(this.ends[i], hi);
      if (e > s) out.push([s, e]);
    }
    return out;
  }

  toArray(): Array<[number, number]> {
    const out: Array<[number, number]> = new Array(this.starts.length);
    for (let i = 0; i < out.length; i++) out[i] = [this.starts[i], this.ends[i]];
    return out;
  }
}

/** A sorted set of line numbers held as disjoint, non adjacent [start, end)
 *  ranges: deleting a selection of 40 million lines is one range, not 40
 *  million entries, and every query is O(log ranges). Lines deleted one
 *  after the other merge into one range. */
export class LineRangeSet {
  private starts: number[] = [];
  private ends: number[] = [];
  private count = 0;

  /** Lines in the set. */
  get size(): number {
    return this.count;
  }

  get rangeCount(): number {
    return this.starts.length;
  }

  startAt(range: number): number {
    return this.starts[range];
  }

  endAt(range: number): number {
    return this.ends[range];
  }

  clear(): void {
    this.starts = [];
    this.ends = [];
    this.count = 0;
  }

  /** The first range ending after `line`: the one holding it, or the next. */
  lowerBound(line: number): number {
    let low = 0;
    let high = this.ends.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.ends[middle] <= line) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  has(line: number): boolean {
    const range = this.lowerBound(line);
    return range < this.starts.length && this.starts[range] <= line;
  }

  add(line: number): void {
    this.addRange(line, line + 1);
  }

  /** Union with [start, end): every range it overlaps or touches merges. */
  addRange(start: number, end: number): void {
    if (!(end > start)) return;
    const first = this.lowerBound(start - 1);
    let last = first;
    let removed = 0;
    let merged = { start, end };
    while (last < this.starts.length && this.starts[last] <= end) {
      merged = { start: Math.min(merged.start, this.starts[last]), end: Math.max(merged.end, this.ends[last]) };
      removed += this.ends[last] - this.starts[last];
      last++;
    }
    this.starts.splice(first, last - first, merged.start);
    this.ends.splice(first, last - first, merged.end);
    this.count += merged.end - merged.start - removed;
  }

  /** Removes one line; false when it was not in the set. */
  delete(line: number): boolean {
    if (!this.has(line)) return false;
    this.removeRange(line, line + 1);
    return true;
  }

  /** Removes every line of [start, end). */
  removeRange(start: number, end: number): void {
    if (!(end > start)) return;
    let range = this.lowerBound(start);
    while (range < this.starts.length && this.starts[range] < end) {
      const rangeStart = this.starts[range];
      const rangeEnd = this.ends[range];
      const cutStart = Math.max(rangeStart, start);
      const cutEnd = Math.min(rangeEnd, end);
      this.count -= cutEnd - cutStart;
      range = this.cut(range, cutStart, cutEnd);
    }
  }

  /** The ranges cut to [low, high), as [start, end) pairs. */
  clipped(low: number, high: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let range = this.lowerBound(low); range < this.starts.length && this.starts[range] < high; range++) {
      const start = Math.max(this.starts[range], low);
      const end = Math.min(this.ends[range], high);
      if (end > start) out.push([start, end]);
    }
    return out;
  }

  toArray(): Array<[number, number]> {
    return this.starts.map((start, range): [number, number] => [start, this.ends[range]]);
  }

  /** Takes [cutStart, cutEnd) out of range `range`; returns the next range. */
  private cut(range: number, cutStart: number, cutEnd: number): number {
    const rangeStart = this.starts[range];
    const rangeEnd = this.ends[range];
    if (cutStart === rangeStart && cutEnd === rangeEnd) {
      this.starts.splice(range, 1);
      this.ends.splice(range, 1);
      return range;
    }
    if (cutStart === rangeStart) this.starts[range] = cutEnd;
    else if (cutEnd === rangeEnd) this.ends[range] = cutStart;
    else {
      this.ends[range] = cutStart;
      this.starts.splice(range + 1, 0, cutEnd);
      this.ends.splice(range + 1, 0, rangeEnd);
      return range + 2;
    }
    return range + 1;
  }
}

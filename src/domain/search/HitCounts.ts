/** Blocks of the index, the first and the last included. */
export interface BlockSpan {
  first: number;
  last: number;
}

/** How many hits of a search each block of the index holds, a block being
 *  the lines from one anchor to the next: 8 bytes an anchor, however many
 *  hits the file has. A hit is found again by reading its block once more. */
export class HitCounts {
  /** At `b`, the hits of blocks 0 to `b`. */
  private readonly ends: Float64Array;

  /** `blocks`, one count per anchor, becomes the running total in place. */
  constructor(
    blocks: Float64Array,
    readonly generation: number,
  ) {
    for (let b = 1; b < blocks.length; b++) blocks[b] += blocks[b - 1];
    this.ends = blocks;
  }

  get total(): number {
    return this.ends.length > 0 ? this.ends[this.ends.length - 1] : 0;
  }

  before(block: number): number {
    return block > 0 ? this.ends[block - 1] : 0;
  }

  /** The block holding hit `rank`, ranks counted from 0 in file order. */
  blockOf(rank: number): number {
    let low = 0;
    let high = this.ends.length - 1;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.ends[middle] > rank) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  /** Blocks `from` to `to` without the empty ones at either end; null when
   *  none of them holds a hit. */
  within(from: number, to: number): BlockSpan | null {
    const first = this.before(from);
    const end = this.ends[Math.min(to, this.ends.length - 1)];
    if (!(end > first)) return null;
    return { first: this.blockOf(first), last: this.blockOf(end - 1) };
  }
}

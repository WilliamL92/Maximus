/** Bytes done across workers that each own a segment of the file. Every
 *  report counts: the per mille gate of the use case decides what is shown. */
export class SegmentProgress {
  private readonly done: number[];

  constructor(
    private readonly lengths: readonly number[],
    private readonly total: number,
  ) {
    this.done = lengths.map(() => 0);
  }

  update(segment: number, bytes: number): void {
    this.done[segment] = Math.max(0, Math.min(this.lengths[segment], bytes));
  }

  complete(segment: number): void {
    this.done[segment] = this.lengths[segment];
  }

  bytesDone(): number {
    return Math.min(this.total, this.done.reduce((sum, bytes) => sum + bytes, 0));
  }
}

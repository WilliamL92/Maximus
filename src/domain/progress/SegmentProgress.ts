import { IntervalGate } from "./IntervalGate";

const reportIntervalMs = 80;

/** Bytes done across workers that each own a segment of the file, reported
 *  at most every 80 ms. */
export class SegmentProgress {
  private readonly done: number[];
  private readonly gate = new IntervalGate(reportIntervalMs);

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

  due(now: number): boolean {
    return this.gate.pass(now);
  }
}

/** Lets an update through at most once per interval. */
export class IntervalGate {
  private last = 0;

  constructor(private readonly intervalMs: number) {}

  pass(now: number): boolean {
    if (now - this.last < this.intervalMs) return false;
    this.last = now;
    return true;
  }
}

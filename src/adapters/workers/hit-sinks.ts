import { HitPick } from "../../application/ports/SearchEngine";
import { JobResult } from "./worker-jobs";

/** Where a scanner puts the hits it finds, in file order. */
export interface HitSink {
  /** Hits seen so far. */
  readonly found: number;
  emit(line: number, column: number, length: number): void;
  /** The job's last message. */
  result(): JobResult;
}

/** Counts the hits of each block of the range: the lines from one index
 *  anchor to the next, `starts` being their first lines. */
export class BlockCounter implements HitSink {
  found = 0;
  private readonly blocks: Float64Array;
  private block = 0;

  constructor(private readonly starts: Float64Array) {
    this.blocks = new Float64Array(starts.length);
  }

  emit(line: number): void {
    const starts = this.starts;
    while (this.block + 1 < starts.length && starts[this.block + 1] <= line) this.block++;
    this.blocks[this.block]++;
    this.found++;
  }

  result(): JobResult {
    return { message: { type: "done", blocks: this.blocks }, transfer: [this.blocks.buffer as ArrayBuffer] };
  }
}

/** Thrown once a pick holds every hit it wants: the scan unwinds at once. */
export class PickComplete extends Error {}

/** Keeps the hits a pick asks for; `max` is at least 1. */
export class HitPicker implements HitSink {
  found = 0;
  private before = 0;
  private skipped = 0;
  private count = 0;
  private readonly lines: Float64Array;
  private readonly cols: Float64Array;
  private readonly lens: Float64Array;

  constructor(private readonly pick: Omit<HitPick, "blocks">) {
    this.lines = new Float64Array(pick.max);
    this.cols = new Float64Array(pick.max);
    this.lens = new Float64Array(pick.max);
  }

  emit(line: number, column: number, length: number): void {
    const { from, skip, max, untilLine } = this.pick;
    if (line >= untilLine) throw new PickComplete();
    this.found++;
    const beforeFrom = line < from.line || (line === from.line && column < from.col);
    if (beforeFrom || this.skipped < skip) {
      if (!beforeFrom) this.skipped++;
      this.before++;
      return;
    }
    this.lines[this.count] = line;
    this.cols[this.count] = column;
    this.lens[this.count] = length;
    if (++this.count >= max) throw new PickComplete();
  }

  result(): JobResult {
    const { before, count, lines, cols, lens } = this;
    return { message: { type: "done", picked: { before, count, lines, cols, lens } }, transfer: [lines.buffer, cols.buffer, lens.buffer] as ArrayBuffer[] };
  }
}

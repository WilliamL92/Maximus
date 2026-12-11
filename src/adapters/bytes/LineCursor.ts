import { LineMarks } from "../../domain/index/line-marks";
import { countNewlines } from "./newline-scan";
import { ScanBuffer } from "./ScanBuffer";

const lineFeed = 0x0a;
/** Nearer than this, counting costs less than looking for an anchor. */
const markLookupBytes = 1 << 14;

/** The line at a point of a window sliding over a range of the file, its
 *  line feeds counted from the last index anchor before the point, never
 *  from the start of the range. */
export class LineCursor {
  line: number;
  /** The current line's first byte in the window, below 0 once dropped. */
  lineStart = 0;
  /** Line feeds before this index of the window are counted. */
  private feedsFrom = 0;
  /** Where byte 0 of the window is in the file. */
  private base: number;
  private nextMark = 0;

  /** `buffer` may give way to a larger one holding the same bytes. */
  constructor(
    public buffer: ScanBuffer,
    private readonly marks: LineMarks,
    start: { byte: number; line: number },
  ) {
    this.base = start.byte;
    this.line = start.line;
  }

  /** Counts up to window index `at`; true when `at` is on a later line. */
  moveTo(at: number): boolean {
    if (at <= this.feedsFrom) return false;
    const jumped = at - this.feedsFrom > markLookupBytes && this.jumpToMark(at);
    const from = this.feedsFrom;
    const feeds = countNewlines(this.buffer, from, at);
    this.feedsFrom = at;
    if (feeds === 0) return jumped;
    this.line += feeds;
    this.lineStart = this.lineStartBefore(at, from);
    return true;
  }

  /** The line holding window index `at`, no earlier than a point reached. */
  lineAt(at: number): number {
    this.moveTo(at);
    return this.line;
  }

  /** Line `line` is known to start at window index `at`. */
  settle(at: number, line: number): void {
    this.feedsFrom = at;
    this.lineStart = at;
    this.line = line;
  }

  /** A short line is walked back here: a native search costs more than
   *  its few bytes. One line feed at least lies in [floor, at). */
  private lineStartBefore(at: number, floor: number): number {
    const bytes = this.buffer.bytes;
    const near = Math.max(floor, at - 64);
    for (let i = at - 1; i >= near; i--) if (bytes[i] === lineFeed) return i + 1;
    return bytes.lastIndexOf(lineFeed, near - 1) + 1;
  }

  /** The window dropped its first `cut` bytes. */
  shift(cut: number): void {
    this.base += cut;
    this.feedsFrom -= cut;
    this.lineStart -= cut;
  }

  /** An anchor is the first byte of a known line: everything before it
   *  needs no counting. */
  private jumpToMark(at: number): boolean {
    const { offsets, lines } = this.marks;
    const limit = this.base + at;
    let k = this.nextMark;
    if (k >= offsets.length || offsets[k] > limit) return false;
    while (k + 1 < offsets.length && offsets[k + 1] <= limit) k++;
    this.nextMark = k + 1;
    const start = offsets[k] - this.base;
    if (start <= this.feedsFrom) return false;
    this.line = lines[k];
    this.lineStart = start;
    this.feedsFrom = start;
    return true;
  }
}

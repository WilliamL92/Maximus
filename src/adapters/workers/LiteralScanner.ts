import { readSync } from "node:fs";
import { isWordByte, lowerAsciiInto, toLowerAscii } from "../bytes/ascii-bytes";
import { countNewlines } from "../bytes/newline-scan";
import { ScanBuffer } from "../bytes/ScanBuffer";
import { utf16Units, utf8SplitPoint } from "../bytes/utf8-bytes";
import { HitBatcher } from "./hit-batcher";
import { ScanRange, SearchProgress } from "./scan-range";

const lineFeed = 0x0a;
const chunkBytes = 1 << 20;
/** An unfinished line is kept whole up to this size; past it, only what is
 *  still needed: one line of several gigabytes is searched in constant
 *  memory. */
const maxKeep = 1 << 20;

export interface LiteralQuery {
  needle: Uint8Array;
  caseInsensitive: boolean;
  wholeWord: boolean;
}

/** Literal search on bytes, in a window sliding over the range: indexOf
 *  (memmem) jumps from match to match, on the raw bytes or their ASCII
 *  lower case; line feeds between matches are counted four bytes at a
 *  time; a hit's column follows from the previous hit of its line, so a
 *  line full of hits is decoded once. O(bytes), whatever the lines. */
export class LiteralScanner {
  private readonly needle: Buffer;
  private readonly needleUnits: number;
  private readonly raw: ScanBuffer;
  private readonly lowered: ScanBuffer;
  private length = 0;
  private line = 0;
  /** The current line's first byte in the window, below 0 once dropped. */
  private lineStart = 0;
  /** Columns of the current line are counted up to here: colUnits. */
  private colPos = 0;
  private colUnits = 0;
  private scanFrom = 0;
  /** Line feeds before this index are counted. */
  private feedsFrom = 0;

  constructor(
    private readonly query: LiteralQuery,
    private readonly hits: HitBatcher,
  ) {
    const needle = Buffer.from(query.needle);
    this.needle = query.caseInsensitive ? toLowerAscii(needle) : needle;
    // A match holds the needle's bytes, ASCII case aside: every hit has
    // the same length once decoded.
    this.needleUnits = needle.toString("utf8").length;
    this.raw = new ScanBuffer(chunkBytes + maxKeep + needle.length + 8);
    this.lowered = query.caseInsensitive ? new ScanBuffer(this.raw.bytes.length) : this.raw;
  }

  scan(descriptor: number, range: ScanRange, progress: SearchProgress): void {
    // A match never spans two lines.
    if (this.needle.length === 0 || this.needle.includes(lineFeed)) return;
    this.line = range.startLine;
    for (let position = range.startByte; ; ) {
      const want = Math.min(chunkBytes, range.endByte - position);
      const read = want > 0 ? readSync(descriptor, this.raw.bytes, this.length, want, position) : 0;
      if (this.query.caseInsensitive && read > 0) lowerAsciiInto(this.raw, this.lowered, this.length + read, this.length);
      position += read;
      this.length += read;
      const final = read === 0 || position >= range.endByte;
      // A candidate is judged only once the byte after it is known.
      this.findUpTo(final ? this.length : this.length - this.needle.length);
      progress.read(read, position - range.startByte);
      if (final) return;
      this.slide();
    }
  }

  private findUpTo(limit: number): void {
    if (limit <= this.scanFrom) return;
    const haystack = this.lowered.bytes.subarray(0, this.length);
    for (let found = haystack.indexOf(this.needle, this.scanFrom); found !== -1 && found < limit; ) {
      this.countLinesTo(found);
      if (this.accepts(found)) {
        this.colUnits += utf16Units(this.raw.bytes, this.colPos, found);
        this.colPos = found;
        this.hits.emit(this.line, this.colUnits, this.needleUnits);
        this.scanFrom = found + this.needle.length;
      } else {
        // A rejected candidate: the next one may overlap it.
        this.scanFrom = found + 1;
      }
      if (this.scanFrom >= limit) break;
      found = haystack.indexOf(this.needle, this.scanFrom);
    }
    if (this.scanFrom < limit) this.scanFrom = limit;
  }

  private countLinesTo(at: number): void {
    if (at <= this.feedsFrom) return;
    const feeds = countNewlines(this.raw, this.feedsFrom, at);
    if (feeds > 0) {
      this.line += feeds;
      this.lineStart = this.raw.bytes.lastIndexOf(lineFeed, at - 1) + 1;
      this.colPos = this.lineStart;
      this.colUnits = 0;
    }
    this.feedsFrom = at;
  }

  private accepts(found: number): boolean {
    if (!this.query.wholeWord) return true;
    const bytes = this.raw.bytes;
    const before = found > this.lineStart ? bytes[found - 1] : 0;
    const afterAt = found + this.needle.length;
    const after = afterAt < this.length && bytes[afterAt] !== lineFeed ? bytes[afterAt] : 0;
    return !isWordByte(before) && !isWordByte(after);
  }

  /** Keeps the current line from its last known column, and one byte of
   *  context before the next lookup (the whole word test). */
  private slide(): void {
    const context = this.scanFrom > 0 ? this.scanFrom - 1 : 0;
    this.countLinesTo(context);
    if (context - this.colPos > maxKeep) {
      // A very long line: its columns are counted, its bytes dropped.
      const split = utf8SplitPoint(this.raw.bytes, context, this.colPos);
      this.colUnits += utf16Units(this.raw.bytes, this.colPos, split);
      this.colPos = split;
    }
    const cut = this.colPos;
    if (cut === 0) return;
    this.raw.bytes.copyWithin(0, cut, this.length);
    if (this.query.caseInsensitive) this.lowered.bytes.copyWithin(0, cut, this.length);
    this.length -= cut;
    this.scanFrom -= cut;
    this.feedsFrom -= cut;
    this.lineStart -= cut;
    this.colPos = 0;
  }
}

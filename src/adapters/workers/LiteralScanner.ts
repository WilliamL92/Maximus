import { readSync } from "node:fs";
import { LineMarks } from "../../domain/index/line-marks";
import { isWordByte } from "../bytes/ascii-bytes";
import { LineCursor } from "../bytes/LineCursor";
import { NeedleFinder, needleFinder } from "../bytes/NeedleFinder";
import { ScanBuffer } from "../bytes/ScanBuffer";
import { utf16Units, utf8SplitPoint } from "../bytes/utf8-bytes";
import { HitBatcher } from "./hit-batcher";
import { ScanRange, SearchProgress } from "./scan-range";
import { threadBuffer } from "./thread-buffers";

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

/** Literal search on bytes, in a window sliding over the range: the finder
 *  jumps from match to match; line feeds are counted only from the index
 *  anchor before a match; a hit's column follows from the previous hit of
 *  its line, so a line full of hits is decoded once. O(bytes), whatever
 *  the lines. */
export class LiteralScanner {
  private readonly needle: Uint8Array;
  private readonly needleUnits: number;
  private readonly finder: NeedleFinder;
  private readonly raw: ScanBuffer;
  private length = 0;
  /** Columns of the current line are counted up to here: colUnits. */
  private colPos = 0;
  private colUnits = 0;
  private scanFrom = 0;

  constructor(
    private readonly query: LiteralQuery,
    private readonly hits: HitBatcher,
  ) {
    this.needle = query.needle;
    this.finder = needleFinder(query.needle, query.caseInsensitive);
    // A match holds the needle's bytes, ASCII case aside: every hit has
    // the same length once decoded.
    this.needleUnits = Buffer.from(query.needle).toString("utf8").length;
    this.raw = threadBuffer("read", chunkBytes + maxKeep + query.needle.length + 8);
  }

  scan(descriptor: number, range: ScanRange & { marks: LineMarks }, progress: SearchProgress): void {
    // A match never spans two lines.
    if (this.needle.length === 0 || this.needle.includes(lineFeed)) return;
    const lines = new LineCursor(this.raw, range.marks, { byte: range.startByte, line: range.startLine });
    for (let position = range.startByte; ; ) {
      const want = Math.min(chunkBytes, range.endByte - position);
      const read = want > 0 ? readSync(descriptor, this.raw.bytes, this.length, want, position) : 0;
      position += read;
      this.length += read;
      const final = read === 0 || position >= range.endByte;
      // A candidate is judged only once the byte after it is known.
      this.findUpTo(final ? this.length : this.length - this.needle.length, lines);
      progress.read(read, position - range.startByte);
      if (final) return;
      this.slide(lines);
    }
  }

  private findUpTo(limit: number, lines: LineCursor): void {
    if (limit <= this.scanFrom) return;
    this.finder.start(this.raw.bytes, this.scanFrom, this.length);
    for (let found = this.finder.next(this.scanFrom); found !== -1 && found < limit; found = this.finder.next(this.scanFrom)) {
      this.moveLines(found, lines);
      if (this.accepts(found, lines.lineStart)) {
        this.colUnits += utf16Units(this.raw.bytes, this.colPos, found);
        this.colPos = found;
        this.hits.emit(lines.line, this.colUnits, this.needleUnits);
        this.scanFrom = found + this.needle.length;
      } else {
        // A rejected candidate: the next one may overlap it.
        this.scanFrom = found + 1;
      }
      if (this.scanFrom >= limit) break;
    }
    if (this.scanFrom < limit) this.scanFrom = limit;
  }

  private moveLines(at: number, lines: LineCursor): void {
    if (!lines.moveTo(at)) return;
    this.colPos = lines.lineStart;
    this.colUnits = 0;
  }

  private accepts(found: number, lineStart: number): boolean {
    if (!this.query.wholeWord) return true;
    const bytes = this.raw.bytes;
    const before = found > lineStart ? bytes[found - 1] : 0;
    const afterAt = found + this.needle.length;
    const after = afterAt < this.length && bytes[afterAt] !== lineFeed ? bytes[afterAt] : 0;
    return !isWordByte(before) && !isWordByte(after);
  }

  /** Keeps the current line from its last known column, and one byte of
   *  context before the next lookup (the whole word test). */
  private slide(lines: LineCursor): void {
    const context = this.scanFrom > 0 ? this.scanFrom - 1 : 0;
    this.moveLines(context, lines);
    if (context - this.colPos > maxKeep) {
      // A very long line: its columns are counted, its bytes dropped.
      const split = utf8SplitPoint(this.raw.bytes, context, this.colPos);
      this.colUnits += utf16Units(this.raw.bytes, this.colPos, split);
      this.colPos = split;
    }
    const cut = this.colPos;
    if (cut === 0) return;
    this.raw.bytes.copyWithin(0, cut, this.length);
    this.length -= cut;
    this.scanFrom -= cut;
    lines.shift(cut);
    this.colPos = 0;
  }
}

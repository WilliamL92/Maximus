import { readSync } from "node:fs";
import { LineMarks } from "../../domain/index/line-marks";
import { pieceEnd } from "../bytes/line-pieces";
import { LineCursor } from "../bytes/LineCursor";
import { ScanBuffer } from "../bytes/ScanBuffer";
import { utf8SplitPoint } from "../bytes/utf8-bytes";
import { HitBatcher } from "./hit-batcher";
import { RegexLines } from "./RegexLines";
import { ScanRange, SearchProgress } from "./scan-range";
import { threadBuffer } from "./thread-buffers";

const lineFeed = 0x0a;
const chunkBytes = 1 << 20;
/** Lines are searched whole, as strings, up to this size; a longer line is
 *  searched in pieces (a match across a cut is missed). */
const maxLineBytes = 1 << 26;

/** Regular expression search with the exact JavaScript semantics, line by
 *  line. Bytes are carried from one read to the next and only whole lines
 *  are decoded: a character is never cut in two at a chunk boundary. Line
 *  numbers come from the index anchors, only where a match needs one. */
export class RegexScanner {
  private buffer = threadBuffer("read", chunkBytes + (1 << 16));
  private readonly lines: RegexLines;

  constructor(pattern: { source: string; flags: string }, hits: HitBatcher) {
    this.lines = new RegexLines(pattern, hits);
  }

  scan(descriptor: number, range: ScanRange & { marks: LineMarks }, progress: SearchProgress): void {
    const cursor = new LineCursor(this.buffer, range.marks, { byte: range.startByte, line: range.startLine });
    let length = 0;
    for (let position = range.startByte; ; ) {
      if (length === this.buffer.bytes.length) length = this.makeRoom(length, cursor);
      const want = Math.min(this.buffer.bytes.length - length, range.endByte - position);
      const read = want > 0 ? readSync(descriptor, this.buffer.bytes, length, want, position) : 0;
      position += read;
      length += read;
      const final = read === 0 || position >= range.endByte;
      // The unfinished last line waits for the next read.
      const end = final ? length : this.buffer.bytes.lastIndexOf(lineFeed, length - 1) + 1;
      this.scanPieces(end, cursor);
      this.drop(end, length, cursor);
      length -= end;
      progress.read(read, position - range.startByte);
      if (final) return;
    }
  }

  private scanPieces(end: number, cursor: LineCursor): void {
    for (let from = 0; from < end; ) {
      const to = pieceEnd(this.buffer.bytes, from, end);
      const text = this.buffer.bytes.toString("utf8", from, to);
      const after = this.lines.scanText(text, () => cursor.lineAt(from));
      if (after !== undefined) cursor.settle(to, after);
      from = to;
    }
  }

  /** The cursor passes the bytes before they go. */
  private drop(cut: number, length: number, cursor: LineCursor): void {
    if (cut === 0) return;
    cursor.moveTo(cut);
    this.buffer.bytes.copyWithin(0, cut, length);
    cursor.shift(cut);
  }

  /** The buffer holds one unfinished line: it grows, or past the limit the
   *  line is searched one piece at a time. Returns the bytes kept. */
  private makeRoom(length: number, cursor: LineCursor): number {
    if (this.buffer.bytes.length < maxLineBytes) {
      const bigger = new ScanBuffer(Math.min(maxLineBytes, this.buffer.bytes.length * 2));
      this.buffer.bytes.copy(bigger.bytes, 0, 0, length);
      this.buffer = cursor.buffer = bigger;
      return length;
    }
    const cut = utf8SplitPoint(this.buffer.bytes, length - 4, 0);
    this.lines.scanPiece(this.buffer.bytes.toString("utf8", 0, cut), cursor.lineAt(0));
    this.drop(cut, length, cursor);
    return length - cut;
  }
}

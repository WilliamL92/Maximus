import { readSync } from "node:fs";
import { utf8SplitPoint } from "../bytes/utf8-bytes";
import { HitBatcher } from "./hit-batcher";
import { ScanRange, SearchProgress } from "./scan-range";

const chunkBytes = 1 << 20;
/** Lines are searched whole, as strings, up to this size; a longer line is
 *  searched in pieces (a match across a cut is missed). */
const maxLineBytes = 1 << 26;

/** Regular expression search with the exact JavaScript semantics, line by
 *  line. Bytes are carried from one read to the next and only whole lines
 *  are decoded: a character is never cut in two at a chunk boundary. */
export class RegexScanner {
  private readonly regex: RegExp;
  private buffer = Buffer.allocUnsafe(chunkBytes + (1 << 16));
  private line = 0;
  /** UTF-16 units of the current line already searched, for a line too
   *  long to be held whole. */
  private colBase = 0;

  constructor(
    pattern: { source: string; flags: string },
    private readonly hits: HitBatcher,
  ) {
    this.regex = new RegExp(pattern.source, pattern.flags);
  }

  scan(descriptor: number, range: ScanRange, progress: SearchProgress): void {
    this.line = range.startLine;
    let length = 0;
    for (let position = range.startByte; ; ) {
      if (length === this.buffer.length) length = this.makeRoom(length);
      const want = Math.min(this.buffer.length - length, range.endByte - position);
      const read = want > 0 ? readSync(descriptor, this.buffer, length, want, position) : 0;
      position += read;
      length += read;
      const final = read === 0 || position >= range.endByte;
      // The unfinished last line waits for the next read.
      const end = final ? length : this.buffer.lastIndexOf(0x0a, length - 1) + 1;
      if (end > 0) {
        this.scanLines(this.buffer.toString("utf8", 0, end));
        if (end < length) this.buffer.copyWithin(0, end, length);
        length -= end;
      }
      progress.read(read, position - range.startByte);
      if (final) return;
    }
  }

  /** The buffer holds one unfinished line: it grows, or past the limit the
   *  line is searched one piece at a time. Returns the bytes kept. */
  private makeRoom(length: number): number {
    if (this.buffer.length < maxLineBytes) {
      const bigger = Buffer.allocUnsafe(Math.min(maxLineBytes, this.buffer.length * 2));
      this.buffer.copy(bigger, 0, 0, length);
      this.buffer = bigger;
      return length;
    }
    const cut = utf8SplitPoint(this.buffer, length - 4, 0);
    const piece = this.buffer.toString("utf8", 0, cut);
    this.scanLine(piece);
    this.colBase += piece.length;
    this.buffer.copyWithin(0, cut, length);
    return length - cut;
  }

  /** `text` is made of whole lines; a last piece without "\n" is the last
   *  line of the range. */
  private scanLines(text: string): void {
    for (let start = 0; start < text.length; ) {
      const feed = text.indexOf("\n", start);
      let end = feed === -1 ? text.length : feed;
      if (end > start && text.charCodeAt(end - 1) === 0x0d) end--;
      this.scanLine(text.slice(start, end));
      this.line++;
      this.colBase = 0;
      if (feed === -1) break;
      start = feed + 1;
    }
  }

  private scanLine(text: string): void {
    const regex = this.regex;
    regex.lastIndex = 0;
    for (let match = regex.exec(text); match !== null; match = regex.exec(text)) {
      this.hits.emit(this.line, this.colBase + match.index, match[0].length);
      // An empty match would match again at the same place forever.
      if (match.index === regex.lastIndex) regex.lastIndex++;
    }
  }
}

import { readSync } from "node:fs";
import { MaximusError } from "../../domain/errors/MaximusError";
import { compileReplacement } from "../../domain/search/replace-line";
import { pieceEnd } from "../bytes/line-pieces";
import { ReplaceProgress } from "./replace-progress";
import { threadBuffer } from "./thread-buffers";
import { ReplaceSink } from "./ReplaceSink";

const chunkBytes = 1 << 20;
/** Lines are matched whole, as strings: a longer one is refused rather
 *  than cut, since a replace must never guess. */
const maxLineBytes = 1 << 28;

/** Applies the pattern to each line apart, its terminator excluded, as
 *  String#replace would on that line. Untouched lines and every terminator
 *  are copied byte for byte: CRLF and bytes that are not UTF-8 survive. */
export class RegexReplacer {
  private buffer = threadBuffer("read", chunkBytes + (1 << 16)).bytes;
  private readonly fill: (match: RegExpExecArray) => string;

  constructor(
    private readonly pattern: RegExp,
    template: string,
    private readonly sink: ReplaceSink,
    private readonly progress: ReplaceProgress,
  ) {
    this.fill = compileReplacement(template);
  }

  run(source: number): void {
    let length = 0;
    for (let position = 0; ; ) {
      if (length === this.buffer.length) this.grow(length);
      const read = readSync(source, this.buffer, length, this.buffer.length - length, position);
      position += read;
      length += read;
      const final = read === 0;
      const end = final ? length : this.buffer.lastIndexOf(0x0a, length - 1) + 1;
      if (end > 0) {
        this.replaceLines(end);
        if (end < length) this.buffer.copyWithin(0, end, length);
        length -= end;
      }
      if (final) return;
      this.progress.read(read, position);
    }
  }

  /** The buffer holds one unfinished line: room is made for it. */
  private grow(length: number): void {
    if (this.buffer.length >= maxLineBytes) {
      throw new MaximusError("regexLineTooLong", "A line is too long (over 256 MB) for a regular-expression replace. The file was left unchanged.");
    }
    const bigger = Buffer.allocUnsafe(Math.min(maxLineBytes, this.buffer.length * 2));
    this.buffer.copy(bigger, 0, 0, length);
    this.buffer = bigger;
  }

  /** buffer [0, end): whole lines, and at the end of the file a last line
   *  without a terminator. */
  private replaceLines(end: number): void {
    let pendingFrom = 0;
    for (let from = 0; from < end; ) {
      const to = pieceEnd(this.buffer, from, end);
      pendingFrom = this.replacePiece(from, to, pendingFrom);
      from = to;
    }
    this.sink.append(this.buffer, pendingFrom, end);
  }

  /** Returns where the bytes not yet handed to the sink start. */
  private replacePiece(from: number, to: number, pendingFrom: number): number {
    const buffer = this.buffer;
    const text = buffer.toString("utf8", from, to);
    // One UTF-16 unit per byte: string offsets are byte offsets.
    const direct = text.length === to - from;
    let textAt = 0;
    let byteAt = from;
    let pending = pendingFrom;
    while (textAt < text.length) {
      const textFeed = text.indexOf("\n", textAt);
      const byteFeed = textFeed === -1 ? to : direct ? from + textFeed : feedByte(buffer, byteAt, to);
      let textEnd = textFeed === -1 ? text.length : textFeed;
      let byteEnd = byteFeed;
      if (textFeed !== -1 && textEnd > textAt && text.charCodeAt(textEnd - 1) === 0x0d) {
        textEnd--;
        byteEnd--;
      }
      const replaced = this.replaceLine(text.slice(textAt, textEnd));
      if (replaced !== null) {
        this.sink.append(buffer, pending, byteAt);
        this.sink.appendText(replaced);
        // Its terminator follows, as it was.
        pending = byteEnd;
      }
      if (textFeed === -1) break;
      textAt = textFeed + 1;
      byteAt = byteFeed + 1;
    }
    return pending;
  }

  /** The new text of a line, or null when nothing in it matches: its bytes
   *  are then kept as they are. Matches go as String#replace takes them,
   *  an empty one stepping one unit on. */
  private replaceLine(line: string): string | null {
    const pattern = this.pattern;
    pattern.lastIndex = 0;
    let match = pattern.exec(line);
    if (match === null) return null;
    let text = "";
    let copied = 0;
    for (; match !== null; match = pattern.exec(line)) {
      text += line.slice(copied, match.index) + this.fill(match);
      copied = match.index + match[0].length;
      this.progress.replacements++;
      if (match[0].length === 0) pattern.lastIndex++;
    }
    return text + line.slice(copied);
  }
}

/** The k-th "\n" of the text is the k-th 0x0a byte. */
function feedByte(buffer: Buffer, from: number, end: number): number {
  const feed = buffer.indexOf(0x0a, from);
  if (feed === -1 || feed >= end) throw new Error("Internal error: line mapping mismatch. The file was left unchanged.");
  return feed;
}

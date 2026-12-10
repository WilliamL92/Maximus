import { readSync } from "node:fs";
import { MaximusError } from "../../domain/errors/MaximusError";
import { expandReplacement } from "../../domain/search/replace-line";
import { ReplaceProgress } from "./replace-progress";
import { ReplaceSink } from "./ReplaceSink";

const chunkBytes = 1 << 20;
/** Lines are matched whole, as strings: a longer one is refused rather
 *  than cut, since a replace must never guess. */
const maxLineBytes = 1 << 28;

/** Applies the pattern to each line apart, its terminator excluded, as
 *  String#replace would on that line. Untouched lines and every terminator
 *  are copied byte for byte: CRLF and bytes that are not UTF-8 survive. */
export class RegexReplacer {
  private buffer = Buffer.allocUnsafe(chunkBytes + (1 << 16));
  private readonly replacer: (...args: unknown[]) => string;

  constructor(
    private readonly pattern: RegExp,
    template: string,
    private readonly sink: ReplaceSink,
    private readonly progress: ReplaceProgress,
  ) {
    this.replacer = (...args: unknown[]) => {
      progress.replacements++;
      return expandReplacement(template, args);
    };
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
    const buffer = this.buffer;
    const text = buffer.toString("utf8", 0, end);
    // One UTF-16 unit per byte: string offsets are byte offsets.
    const direct = text.length === end;
    let textAt = 0;
    let byteAt = 0;
    let pendingFrom = 0;
    while (textAt < text.length) {
      const textFeed = text.indexOf("\n", textAt);
      const byteFeed = textFeed === -1 ? end : direct ? textFeed : feedByte(buffer, byteAt, end);
      let textEnd = textFeed === -1 ? text.length : textFeed;
      let byteEnd = byteFeed;
      if (textFeed !== -1 && textEnd > textAt && text.charCodeAt(textEnd - 1) === 0x0d) {
        textEnd--;
        byteEnd--;
      }
      const replaced = this.replaceLine(text.slice(textAt, textEnd));
      if (replaced !== null) {
        this.sink.append(buffer, pendingFrom, byteAt);
        this.sink.appendText(replaced);
        // Its terminator follows, as it was.
        pendingFrom = byteEnd;
      }
      if (textFeed === -1) break;
      textAt = textFeed + 1;
      byteAt = byteFeed + 1;
    }
    this.sink.append(buffer, pendingFrom, end);
  }

  /** The new text of a line, or null when nothing in it matches. */
  private replaceLine(line: string): string | null {
    this.pattern.lastIndex = 0;
    if (!this.pattern.test(line)) return null;
    this.pattern.lastIndex = 0;
    return line.replace(this.pattern, this.replacer);
  }
}

/** The k-th "\n" of the text is the k-th 0x0a byte. */
function feedByte(buffer: Buffer, from: number, end: number): number {
  const feed = buffer.indexOf(0x0a, from);
  if (feed === -1 || feed >= end) throw new Error("Internal error: line mapping mismatch. The file was left unchanged.");
  return feed;
}

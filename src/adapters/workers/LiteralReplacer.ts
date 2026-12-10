import { readSync } from "node:fs";
import { isWordByte, lowerAsciiInto, toLowerAscii } from "../bytes/ascii-bytes";
import { ScanBuffer } from "../bytes/ScanBuffer";
import { ReplaceProgress } from "./replace-progress";
import { ReplaceSink } from "./ReplaceSink";

const chunkBytes = 1 << 20;

export interface LiteralQuery {
  needle: Uint8Array;
  replacement: Uint8Array;
  caseInsensitive: boolean;
  wholeWord: boolean;
}

/** Replaces a literal on raw bytes, through a window sliding over the
 *  file: between two reads only the bytes that can still take part in a
 *  match are kept (the needle's length, and one byte of context for the
 *  whole word test), so memory stays flat whatever the length of lines. */
export class LiteralReplacer {
  private readonly needle: Uint8Array;
  /** A Buffer again: the worker receives a plain Uint8Array. */
  private readonly replacement: Buffer;
  private readonly raw: ScanBuffer;
  private readonly lowered: ScanBuffer;
  private length = 0;
  /** Where the next lookup starts. */
  private scanFrom = 0;
  /** The bytes before this index are written out or replaced. */
  private copyFrom = 0;

  constructor(
    private readonly query: LiteralQuery,
    private readonly sink: ReplaceSink,
    private readonly progress: ReplaceProgress,
  ) {
    this.needle = query.caseInsensitive ? toLowerAscii(query.needle) : query.needle;
    this.replacement = Buffer.from(query.replacement);
    this.raw = new ScanBuffer(chunkBytes + query.needle.length + 8);
    this.lowered = query.caseInsensitive ? new ScanBuffer(this.raw.bytes.length) : this.raw;
  }

  run(source: number): void {
    const bytes = this.raw.bytes;
    for (let position = 0; ; ) {
      const read = readSync(source, bytes, this.length, chunkBytes, position);
      if (this.query.caseInsensitive && read > 0) lowerAsciiInto(this.raw, this.lowered, this.length + read, this.length);
      position += read;
      this.length += read;
      const final = read === 0;
      // A candidate is judged only once the byte after it is known.
      this.replaceUpTo(final ? this.length : this.length - this.needle.length);
      if (final) {
        this.sink.append(bytes, this.copyFrom, this.length);
        return;
      }
      this.progress.read(read, position);
      this.slide();
    }
  }

  private replaceUpTo(limit: number): void {
    const size = this.needle.length;
    if (size === 0 || limit <= this.scanFrom) return;
    const haystack = this.lowered.bytes.subarray(0, this.length);
    for (let found = haystack.indexOf(this.needle, this.scanFrom); found !== -1 && found < limit; ) {
      if (this.accepts(found)) {
        this.sink.append(this.raw.bytes, this.copyFrom, found);
        this.sink.append(this.replacement, 0, this.replacement.length);
        this.progress.replacements++;
        this.copyFrom = found + size;
        this.scanFrom = this.copyFrom;
      } else {
        // A rejected candidate: the next one may start one byte later.
        this.scanFrom = found + 1;
      }
      if (this.scanFrom >= limit) break;
      found = haystack.indexOf(this.needle, this.scanFrom);
    }
    if (this.scanFrom < limit) this.scanFrom = limit;
  }

  /** The byte before index 0 exists only at the start of the file; a line
   *  terminator is no word byte, so line ends need no special case. */
  private accepts(found: number): boolean {
    if (!this.query.wholeWord) return true;
    const bytes = this.raw.bytes;
    const before = found > 0 ? bytes[found - 1] : 0;
    const afterAt = found + this.needle.length;
    const after = afterAt < this.length ? bytes[afterAt] : 0;
    return !isWordByte(before) && !isWordByte(after);
  }

  /** Writes out what is settled and keeps one byte of context before the
   *  next lookup. */
  private slide(): void {
    const keep = this.scanFrom > 0 ? this.scanFrom - 1 : 0;
    if (keep > this.copyFrom) {
      this.sink.append(this.raw.bytes, this.copyFrom, keep);
      this.copyFrom = keep;
    }
    if (keep === 0) return;
    this.raw.bytes.copyWithin(0, keep, this.length);
    if (this.query.caseInsensitive) this.lowered.bytes.copyWithin(0, keep, this.length);
    this.length -= keep;
    this.scanFrom -= keep;
    this.copyFrom -= keep;
  }
}

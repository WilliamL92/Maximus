import { FileHandle } from "node:fs/promises";
import { HitBatcher } from "./hit-batcher";
import { readChunks, ScanRange } from "./scan-range";

const lineFeed = 0x0a;
const empty: Buffer = Buffer.alloc(0);

export interface LiteralQuery {
  needle: Uint8Array;
  caseInsensitive: boolean;
  wholeWord: boolean;
}

/** The line count and where the current line starts, kept up to date as
 *  the scan jumps from match to match. */
interface LineCursor {
  line: number;
  lineStart: number;
  counted: number;
}

function isWordByte(byte: number): boolean {
  return (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a) || byte === 0x5f;
}

/** ASCII letters only: other bytes keep their case, so a query with
 *  accented letters matches their exact case. */
function toLowerAscii(bytes: Buffer): Buffer {
  const lower = Buffer.allocUnsafe(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    lower[i] = byte >= 0x41 && byte <= 0x5a ? byte + 32 : byte;
  }
  return lower;
}

function countLineFeeds(bytes: Buffer, end: number): number {
  let count = 0;
  for (let i = 0; i < end; i++) if (bytes[i] === lineFeed) count++;
  return count;
}

function advance(bytes: Buffer, cursor: LineCursor, to: number): void {
  for (let i = cursor.counted; i < to; i++) {
    if (bytes[i] === lineFeed) {
      cursor.line++;
      cursor.lineStart = i + 1;
    }
  }
  cursor.counted = to;
}

/** Literal search on raw bytes: Buffer#indexOf (memmem) jumps from match to
 *  match and the line feeds between them keep the count, so a chunk costs
 *  its size whatever the number of lines or matches. */
export class LiteralScanner {
  private readonly needle: Buffer;

  constructor(
    private readonly query: LiteralQuery,
    private readonly hits: HitBatcher,
  ) {
    const needle = Buffer.from(query.needle);
    this.needle = query.caseInsensitive ? toLowerAscii(needle) : needle;
  }

  async scan(file: FileHandle, range: ScanRange, onChunk: (bytesDone: number) => void): Promise<void> {
    let carry = empty;
    let line = range.startLine;
    const visit = (chunk: Buffer, isLast: boolean) => {
      const bytes = carry.length === 0 ? chunk : Buffer.concat([carry, chunk], carry.length + chunk.length);
      // Whole lines only, except in the last chunk, whose final line may
      // have no line feed.
      const end = isLast ? bytes.length : bytes.lastIndexOf(lineFeed) + 1;
      if (end > 0) line = this.scanLines(bytes, end, line);
      carry = end < bytes.length ? bytes.subarray(end) : empty;
    };
    await readChunks(file, range, visit, onChunk);
  }

  private scanLines(bytes: Buffer, end: number, line: number): number {
    const lookup = this.query.caseInsensitive ? toLowerAscii(bytes) : bytes;
    let found = lookup.indexOf(this.needle, 0);
    if (found === -1 || found >= end) return line + countLineFeeds(bytes, end);
    const cursor: LineCursor = { line, lineStart: 0, counted: 0 };
    const step = this.needle.length > 0 ? this.needle.length : 1;
    while (found !== -1 && found < end) {
      advance(bytes, cursor, found);
      if (this.accepts(bytes, found, cursor.lineStart, end)) this.emit(bytes, found, cursor);
      if (found + step >= end) break;
      found = lookup.indexOf(this.needle, found + step);
    }
    advance(bytes, cursor, end);
    return cursor.line;
  }

  /** A match never spans two lines; a whole-word match needs non-word
   *  bytes (or a line edge) on both sides. */
  private accepts(bytes: Buffer, found: number, lineStart: number, end: number): boolean {
    const after = found + this.needle.length;
    for (let i = found; i < after; i++) if (bytes[i] === lineFeed) return false;
    if (!this.query.wholeWord) return true;
    const before = found > lineStart ? bytes[found - 1] : 0;
    const next = after < end && bytes[after] !== lineFeed ? bytes[after] : 0;
    return !isWordByte(before) && !isWordByte(next);
  }

  /** Columns and lengths count UTF-16 units, as the webview measures text:
   *  only the line's prefix and the match are decoded. */
  private emit(bytes: Buffer, found: number, cursor: LineCursor): void {
    const column = bytes.toString("utf8", cursor.lineStart, found).length;
    const length = bytes.toString("utf8", found, found + this.needle.length).length;
    this.hits.emit(cursor.line, column, length);
  }
}

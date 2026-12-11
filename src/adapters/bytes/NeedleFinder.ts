import { isAsciiLetter } from "./ascii-bytes";

/** Finds a literal in a window of bytes: `start` once per state of the
 *  window, then `next` gives the first match at or after a point, or -1. */
export interface NeedleFinder {
  start(bytes: Buffer, from: number, to: number): void;
  next(from: number): number;
}

class ByteFinder implements NeedleFinder {
  private haystack: Buffer = Buffer.alloc(0);

  constructor(private readonly needle: Buffer) {}

  start(bytes: Buffer, _from: number, to: number): void {
    this.haystack = bytes.subarray(0, to);
  }

  next(from: number): number {
    return this.haystack.indexOf(this.needle, from);
  }
}

/** Bytes read as Latin-1 at a time: strings this short die young, in the
 *  cheap part of the heap; a megabyte each piled up in every worker. */
const pieceBytes = 1 << 15;

/** ASCII letters folded, every other byte exact, as `findLiteral` rules.
 *  The bytes are read as Latin-1, one character each, and matched by the
 *  regular expression engine, which skips ahead on its own: about twice
 *  as fast as lowering every byte first, and with no second buffer.
 *  Pieces overlap by the needle's length less one: no match is missed. */
class FoldFinder implements NeedleFinder {
  private bytes: Buffer = Buffer.alloc(0);
  private to = 0;
  private text = "";
  /** The window indexes `text` covers: [offset, end). */
  private offset = 0;
  private end = 0;

  constructor(
    private readonly pattern: RegExp,
    private readonly length: number,
  ) {}

  start(bytes: Buffer, from: number, to: number): void {
    this.bytes = bytes;
    this.to = to;
    this.text = "";
    this.offset = this.end = from;
  }

  next(from: number): number {
    for (let at = from; ; ) {
      if (at >= this.offset && at + this.length <= this.end) {
        this.pattern.lastIndex = at - this.offset;
        if (this.pattern.test(this.text)) return this.pattern.lastIndex - this.length + this.offset;
      }
      if (this.end >= this.to) return -1;
      at = Math.max(at, this.end - this.length + 1);
      this.offset = at;
      this.end = Math.min(this.to, at + pieceBytes + this.length);
      this.text = this.bytes.toString("latin1", at, this.end);
    }
  }
}

function escaped(byte: number): string {
  return `\\x${byte.toString(16).padStart(2, "0")}`;
}

/** An ASCII needle folds with the `i` flag: no Latin-1 character folds onto
 *  ASCII. A non ASCII byte would fold onto another byte, so then each
 *  letter gets a class and nothing else is folded. */
function foldPattern(needle: Uint8Array): RegExp {
  const ascii = needle.every((byte) => byte < 0x80);
  const parts = Array.from(needle, (byte) => {
    if (!isAsciiLetter(byte)) return escaped(byte);
    const letter = String.fromCharCode(byte | 0x20);
    return ascii ? letter : `[${letter}${letter.toUpperCase()}]`;
  });
  return new RegExp(parts.join(""), ascii ? "gi" : "g");
}

/** Case only matters for ASCII letters: without one, the raw bytes are
 *  searched as they are, at memchr speed. */
export function needleFinder(needle: Uint8Array, caseInsensitive: boolean): NeedleFinder {
  if (!caseInsensitive || !needle.some(isAsciiLetter)) return new ByteFinder(Buffer.from(needle));
  return new FoldFinder(foldPattern(needle), needle.length);
}

/**
 * Word-at-a-time (SWAR) byte scanning helpers shared by the workers and the
 * main thread.
 *
 * V8 has no SIMD, but a `Uint32Array` view over the same memory lets us test
 * four bytes per iteration with plain int32 arithmetic. On typical text this
 * is ~3x faster than a byte loop for counting `\n` and ~4x faster for ASCII
 * lower-casing, and — unlike `Buffer.indexOf` in a loop — the throughput does
 * not collapse on files made of very short lines.
 *
 * None of the tricks below depend on byte order: they only ask "does this
 * word contain the byte?" and then fall back to a per-byte check, or apply
 * the same transform to every byte lane.
 */

const NL = 0x0a;
const NL_WORD = 0x0a0a0a0a;

/**
 * A fixed block of memory exposed both as a `Buffer` (for `fs.read`,
 * `indexOf`, decoding) and as a `Uint32Array` (for the SWAR loops).
 * Allocated once and reused for every chunk: no per-chunk allocation, no
 * page faults on fresh memory, no GC pressure.
 */
export class ScanBuffer {
  readonly bytes: Buffer;
  readonly words: Uint32Array;

  constructor(size: number) {
    // Round up to a multiple of 4 so the word view covers every byte.
    const cap = (size + 3) & ~3;
    const ab = new ArrayBuffer(cap);
    this.bytes = Buffer.from(ab);
    this.words = new Uint32Array(ab);
  }

  get capacity(): number { return this.bytes.length; }
}

/** Number of `\n` bytes in `[from, to)`. */
export function countNewlines(sb: ScanBuffer, from: number, to: number): number {
  const u8 = sb.bytes;
  if (to - from < 16) {
    let c = 0;
    for (let i = from; i < to; i++) if (u8[i] === NL) c++;
    return c;
  }
  const u32 = sb.words;
  let count = 0;
  let i = from;
  // Head: up to the next word boundary.
  const headEnd = (from + 3) & ~3;
  for (; i < headEnd; i++) if (u8[i] === NL) count++;
  // Body: whole words.
  const wordEnd = to >>> 2;
  for (let w = i >>> 2; w < wordEnd; w++) {
    const x = u32[w] ^ NL_WORD;
    // Exact per-lane zero test (no carries between lanes): bit 7 of a lane
    // is set iff that byte of `x` is zero, i.e. the source byte is `\n`.
    const t = ~(((x & 0x7f7f7f7f) + 0x7f7f7f7f) | x | 0x7f7f7f7f);
    if (t !== 0) count += Math.imul(t >>> 7, 0x01010101) >>> 24;
  }
  // Tail.
  for (i = wordEnd << 2; i < to; i++) if (u8[i] === NL) count++;
  return count;
}

/**
 * Scans `[from, to)` counting `\n`, and records the position *after* every
 * `step`-th newline (i.e. the start of the following line) into `anchors`.
 *
 * `untilAnchor` is the number of newlines still to see before the next
 * anchor; the updated value is returned through `state` so the caller can
 * carry it across chunks.
 *
 * `base` is the absolute file offset of byte 0 of the buffer.
 */
export interface AnchorScanState {
  count: number;        // newlines seen so far (whole range)
  untilAnchor: number;  // newlines left before the next anchor
  lastNlEnd: number;    // absolute offset just after the last newline, or -1
}

export function scanForAnchors(
  sb: ScanBuffer,
  from: number,
  to: number,
  base: number,
  step: number,
  state: AnchorScanState,
  anchors: number[]
): void {
  const u8 = sb.bytes;
  const u32 = sb.words;
  let count = state.count;
  let until = state.untilAnchor;
  let lastNl = -1;

  let i = from;
  const headEnd = Math.min(to, (from + 3) & ~3);
  for (; i < headEnd; i++) {
    if (u8[i] === NL) {
      count++; lastNl = i;
      if (--until === 0) { anchors.push(base + i + 1); until = step; }
    }
  }
  const wordEnd = to >>> 2;
  for (let w = i >>> 2; w < wordEnd; w++) {
    const x = u32[w] ^ NL_WORD;
    // "Has a zero byte" predicate (exact as a yes/no answer).
    if (((x - 0x01010101) & ~x & 0x80808080) !== 0) {
      const j = w << 2;
      for (let k = j; k < j + 4; k++) {
        if (u8[k] === NL) {
          count++; lastNl = k;
          if (--until === 0) { anchors.push(base + k + 1); until = step; }
        }
      }
    }
  }
  i = Math.max(i, wordEnd << 2);
  for (; i < to; i++) {
    if (u8[i] === NL) {
      count++; lastNl = i;
      if (--until === 0) { anchors.push(base + i + 1); until = step; }
    }
  }

  state.count = count;
  state.untilAnchor = until;
  if (lastNl !== -1) state.lastNlEnd = base + lastNl + 1;
}

/**
 * Finds the `n`-th (1-based) `\n` in `[from, to)`.
 * Returns its index, or `-(found + 1)` when the range holds fewer than `n`
 * newlines (`found` = how many it does hold), so the caller can continue in
 * the next chunk.
 */
export function findNthNewline(buf: Buffer, from: number, to: number, n: number): number {
  let seen = 0;
  let p = from;
  while (p < to) {
    const nl = buf.indexOf(NL, p);
    if (nl === -1 || nl >= to) break;
    if (++seen === n) return nl;
    p = nl + 1;
  }
  return -(seen + 1);
}

/**
 * Writes the ASCII-lower-cased copy of `src[from, len)` into `dst`.
 * Bytes >= 0x80 are copied untouched, so UTF-8 sequences survive and a
 * lower-cased ASCII needle can be searched with `Buffer.indexOf`.
 *
 * `from` is rounded down to a word boundary: up to 3 bytes before it are
 * lower-cased again from `src`, which is harmless as long as `src` already
 * holds them.
 */
export function lowerAsciiInto(src: ScanBuffer, dst: ScanBuffer, len: number, from: number = 0): void {
  const s32 = src.words;
  const d32 = dst.words;
  const words = len >>> 2;
  for (let i = from >>> 2; i < words; i++) {
    const x = s32[i];
    const h = x & 0x7f7f7f7f;
    // Bit 7 of a lane is set iff the byte is in 'A'..'Z'.
    const m = ((h + 0x3f3f3f3f) & ~(h + 0x25252525) & ~x) & 0x80808080;
    d32[i] = x | (m >>> 2);
  }
  const s8 = src.bytes;
  const d8 = dst.bytes;
  for (let i = words << 2; i < len; i++) {
    const b = s8[i];
    d8[i] = (b >= 0x41 && b <= 0x5a) ? b + 32 : b;
  }
}

/** ASCII lower-case of a small buffer (needles). */
export function toLowerAscii(buf: Uint8Array): Buffer {
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    out[i] = (b >= 0x41 && b <= 0x5a) ? b + 32 : b;
  }
  return out;
}

export function isWordByte(b: number): boolean {
  return (b >= 0x30 && b <= 0x39)   // 0-9
    || (b >= 0x41 && b <= 0x5a)     // A-Z
    || (b >= 0x61 && b <= 0x7a)     // a-z
    || b === 0x5f;                  // _
}

export function hasNonAscii(buf: Uint8Array): boolean {
  for (let i = 0; i < buf.length; i++) if (buf[i] >= 0x80) return true;
  return false;
}

/**
 * Number of UTF-16 code units `buf[from, to)` decodes to — i.e. the
 * `.length` of the string the editor shows for those bytes, invalid
 * sequences included (each becomes one U+FFFD, exactly like `toString`).
 */
export function utf16Units(buf: Buffer, from: number, to: number): number {
  const n = to - from;
  if (n <= 0) return 0;
  if (n <= 128) {
    // Pure ASCII (the overwhelmingly common case): one unit per byte.
    let i = from;
    while (i < to && buf[i] < 0x80) i++;
    if (i === to) return n;
  }
  return buf.toString('utf8', from, to).length;
}

/**
 * Largest position `s` in `[max(lo, q - 3), q]` where a UTF-8 decoder
 * reading `buf` from `lo` is in its initial state, so that decoding
 * `[lo, s)` and `[s, …)` separately gives the same text as decoding them
 * in one go. Used to cut a line that is too long to be kept in memory
 * without ever splitting a character.
 */
export function utf8SplitPoint(buf: Buffer, q: number, lo: number): number {
  let s = q;
  for (let back = 0; back < 3 && s > lo && (buf[s] & 0xc0) === 0x80; back++) s--;
  // Still on a continuation byte after backing up over three of them: no
  // sequence can be that long, so whatever precedes `q` is complete (or
  // already invalid) and the decoder is at rest at `q` itself.
  if (s > lo && (buf[s] & 0xc0) === 0x80) return q;
  return s;
}

import { ScanBuffer } from "./ScanBuffer";

const lineFeed = 0x0a;
const lineFeedWord = 0x0a0a0a0a;

/** Bit 7 of a lane set exactly where `word` holds a line feed: no carry
 *  crosses lanes, so a lane never reports its neighbour's byte. */
export function feedLanes(word: number): number {
  const x = word ^ lineFeedWord;
  return ~(((x & 0x7f7f7f7f) + 0x7f7f7f7f) | x | 0x7f7f7f7f);
}

/** The line feeds `feedLanes` marked: a popcount of four bits. */
export function feedsIn(lanes: number): number {
  return Math.imul(lanes >>> 7, 0x01010101) >>> 24;
}

/** Line feeds in [from, to), four bytes per step with int32 arithmetic
 *  (V8 has no SIMD): about three times a byte loop, and unlike `indexOf`
 *  it does not slow down on very short lines. Byte order does not matter. */
export function countNewlines(buffer: ScanBuffer, from: number, to: number): number {
  const bytes = buffer.bytes;
  let count = 0;
  if (to - from < 16) {
    for (let i = from; i < to; i++) if (bytes[i] === lineFeed) count++;
    return count;
  }
  let i = from;
  for (const headEnd = (from + 3) & ~3; i < headEnd; i++) if (bytes[i] === lineFeed) count++;
  const words = buffer.words;
  const wordEnd = to >>> 2;
  for (let w = i >>> 2; w < wordEnd; w++) {
    const lanes = feedLanes(words[w]);
    if (lanes !== 0) count += feedsIn(lanes);
  }
  for (i = wordEnd << 2; i < to; i++) if (bytes[i] === lineFeed) count++;
  return count;
}

/** The index of the n-th (from 1) line feed in [from, to); when there are
 *  fewer, -(found + 1), so the caller goes on in the next chunk. */
export function findNthNewline(buffer: Buffer, from: number, to: number, n: number): number {
  let seen = 0;
  for (let at = buffer.indexOf(lineFeed, from); at !== -1 && at < to; at = buffer.indexOf(lineFeed, at + 1)) {
    if (++seen === n) return at;
  }
  return -(seen + 1);
}

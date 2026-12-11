const lineFeed = 0x0a;
/** Text is decoded a few dozen kilobytes of whole lines at a time: the
 *  decoder is several times faster on strings of this size than on a
 *  megabyte of mixed text. */
const pieceBytes = 1 << 15;

/** The end of the whole lines from `from` on, in [from, end), that fill
 *  one piece, or of the one line that is longer; `end` closes the last. */
export function pieceEnd(bytes: Buffer, from: number, end: number): number {
  if (end - from <= pieceBytes) return end;
  const before = bytes.lastIndexOf(lineFeed, from + pieceBytes - 1);
  if (before >= from) return before + 1;
  const after = bytes.indexOf(lineFeed, from + pieceBytes);
  return after === -1 || after >= end ? end : after + 1;
}

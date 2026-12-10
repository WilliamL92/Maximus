/** The UTF-16 length the editor shows for bytes [from, to). */
export function utf16Units(bytes: Buffer, from: number, to: number): number {
  const length = to - from;
  if (length <= 0) return 0;
  if (length <= 128) {
    let i = from;
    while (i < to && bytes[i] < 0x80) i++;
    if (i === to) return length;
  }
  return bytes.toString("utf8", from, to).length;
}

/** The last point in [max(lo, q - 3), q] between two characters: a line
 *  too long to keep is cut there, never inside a character. */
export function utf8SplitPoint(bytes: Buffer, q: number, lo: number): number {
  let split = q;
  for (let back = 0; back < 3 && split > lo && (bytes[split] & 0xc0) === 0x80; back++) split--;
  // No character has four continuation bytes: q was invalid already.
  if (split > lo && (bytes[split] & 0xc0) === 0x80) return q;
  return split;
}

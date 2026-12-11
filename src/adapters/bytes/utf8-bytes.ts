/** Past this, the native decoder is faster than a loop in JavaScript. */
const maxCountedBytes = 256;

/** The UTF-16 length the editor shows for bytes [from, to). A short run,
 *  between two nearby hits, is counted here without a decode; the decoder
 *  settles invalid UTF-8, which it replaces its own way. */
export function utf16Units(bytes: Buffer, from: number, to: number): number {
  const length = to - from;
  if (length <= 0) return 0;
  const counted = length <= maxCountedBytes ? validUnits(bytes, from, to) : -1;
  return counted >= 0 ? counted : bytes.toString("utf8", from, to).length;
}

function validUnits(bytes: Buffer, from: number, to: number): number {
  let units = 0;
  for (let i = from; i < to; ) {
    const lead = bytes[i];
    if (lead < 0x80) {
      units++;
      i++;
      continue;
    }
    const size = sequenceSize(bytes, i, to);
    if (size === 0) return -1;
    units += size === 4 ? 2 : 1;
    i += size;
  }
  return units;
}

/** Valid sequences only: no overlong form, no surrogate, nothing above
 *  U+10FFFF, nothing cut at `to`. */
function leadSize(lead: number): number {
  if (lead >= 0xc2 && lead <= 0xdf) return 2;
  if (lead >= 0xe0 && lead <= 0xef) return 3;
  return lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;
}

function sequenceSize(bytes: Buffer, at: number, to: number): number {
  const lead = bytes[at];
  const size = leadSize(lead);
  if (size === 0 || at + size > to) return 0;
  const second = bytes[at + 1];
  const low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
  const high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
  if (second < low || second > high) return 0;
  for (let k = 2; k < size; k++) if ((bytes[at + k] & 0xc0) !== 0x80) return 0;
  return size;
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

import { SparseLineIndex } from "./SparseLineIndex";

/** Every offset at or after `fromOffset` moved by `deltaBytes`. */
export interface ByteShift {
  fromOffset: number;
  deltaBytes: number;
}

/** Moves the anchors of `index` after a save that kept every line feed:
 *  O(lines / step) instead of reading the whole file again. */
export function patchSparseIndex(index: SparseLineIndex, shifts: ByteShift[]): void {
  if (shifts.length === 0) return;
  const sorted = [...shifts].sort((a, b) => a.fromOffset - b.fromOffset);
  const offsets = index.offsets;
  let next = 0;
  let cumulative = 0;
  for (let k = 0; k < offsets.length; k++) {
    const original = offsets[k];
    while (next < sorted.length && sorted[next].fromOffset <= original) {
      cumulative += sorted[next].deltaBytes;
      next++;
    }
    offsets[k] = original + cumulative;
  }
  for (; next < sorted.length; next++) cumulative += sorted[next].deltaBytes;
  index.eofOffset += cumulative;
}

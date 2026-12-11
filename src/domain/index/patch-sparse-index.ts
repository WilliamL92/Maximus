import { newAnchors, SparseLineIndex } from "./SparseLineIndex";

/** One replaced byte range of a rewrite; [start, end) is in the file as it
 *  was before. A zero width range is an insertion. */
export interface IndexShift {
  start: number;
  end: number;
  /** Bytes written in place of the range, minus its length. */
  deltaBytes: number;
  /** Line feeds written in place of the range, minus those it held. */
  deltaLines: number;
}

/** Past this many steps between two anchors a patched index is degraded:
 *  the caller rebuilds it. */
const maxGapFactor = 8;

interface Anchors {
  lines: Float64Array;
  offsets: Float64Array;
}

/** Each anchor moved and renumbered by the shifts wholly before it. One
 *  strictly inside a replaced range is dropped (the old count bounds the
 *  new one); one at its start stays: what is written there begins a line. */
function shiftedAnchors(index: SparseLineIndex, shifts: readonly IndexShift[], newSize: number): Anchors | null {
  const lines = newAnchors(index.anchorLines.length);
  const offsets = newAnchors(index.anchorLines.length);
  let count = 1;
  const maxGap = index.step * maxGapFactor;
  let next = 0;
  let bytes = 0;
  let lineDelta = 0;
  for (let k = 0; k < index.anchorLines.length; k++) {
    const offset = index.anchorOffsets[k];
    while (next < shifts.length && shifts[next].start < offset && shifts[next].end <= offset) {
      bytes += shifts[next].deltaBytes;
      lineDelta += shifts[next].deltaLines;
      next++;
    }
    if (next < shifts.length && shifts[next].start < offset) continue;
    const line = index.anchorLines[k] + lineDelta;
    const moved = offset + bytes;
    // Nothing starts at the end of the file, and an anchor at the end of a
    // deleted range collapses onto the one at its start.
    if (moved >= newSize || line <= lines[count - 1] || moved <= offsets[count - 1]) continue;
    if (line - lines[count - 1] > maxGap) return null;
    lines[count] = line;
    offsets[count++] = moved;
  }
  return { lines: lines.subarray(0, count), offsets: offsets.subarray(0, count) };
}

/** Updates the index after a rewrite without reading the file, in
 *  O(anchors + shifts). `shifts` are sorted and do not overlap. False, the
 *  index untouched, when the result would be degraded: rebuild it then. */
export function patchSparseIndex(
  index: SparseLineIndex,
  shifts: readonly IndexShift[],
  newSize: number,
  endsWithNewline: boolean,
): boolean {
  const lineDelta = shifts.reduce((sum, shift) => sum + shift.deltaLines, 0);
  const newlines = index.totalLines - (index.hasTrailingLine ? 1 : 0) + lineDelta;
  if (newlines < 0 || newSize < 0) return false;
  const anchors = shiftedAnchors(index, shifts, newSize);
  if (!anchors) return false;
  if (newlines - anchors.lines[anchors.lines.length - 1] > index.step * maxGapFactor) return false;
  index.install({
    anchorLines: anchors.lines,
    anchorOffsets: anchors.offsets,
    newlineCount: newlines,
    size: newSize,
    endsWithNewline,
  });
  return true;
}

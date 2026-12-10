import { SparseLineIndex } from "./SparseLineIndex";

const minParallelBytes = 16 * 1024 * 1024;
/** Each extra worker must have this much to read to pay for its start. */
const minBytesPerWorker = 8 * 1024 * 1024;

export interface ByteRange {
  startByte: number;
  endByte: number;
}

export interface LineRange extends ByteRange {
  startLine: number;
  /** No line of the range has a higher number. */
  endLine: number;
}

/** How many workers share a file: the setting (0, a negative or a non
 *  numeric value means one per core), never more than the cores, one below
 *  16 MB, at least 8 MB each. Taken whole: a fractional count once left the
 *  end of the file unread. */
export function workerCount(size: number, requested: unknown, cores: number): number {
  const wanted = typeof requested === "number" && Number.isFinite(requested) ? Math.floor(requested) : 0;
  let count = wanted >= 1 ? Math.min(wanted, cores) : cores;
  if (size < minParallelBytes) count = 1;
  return Math.max(1, Math.min(count, Math.floor(size / minBytesPerWorker)));
}

/** Equal byte shares: counting line feeds needs no line alignment. */
export function splitBytes(size: number, count: number): ByteRange[] {
  const share = Math.ceil(size / count);
  const ranges: ByteRange[] = [];
  for (let i = 0; i < count; i++) {
    const startByte = i * share;
    const endByte = i === count - 1 ? size : Math.min(size, (i + 1) * share);
    if (endByte > startByte) ranges.push({ startByte, endByte });
  }
  return ranges;
}

/** Up to `count` ranges of about the same number of bytes from anchor
 *  `first` to byte `size`, each starting on an index anchor: the first byte
 *  of a line whose number is known, so no worker has to scan for it. */
export function splitByAnchors(index: SparseLineIndex, size: number, count: number, first = 0): LineRange[] {
  const { anchorLines, anchorOffsets } = index;
  const start = anchorOffsets[first];
  const cuts = [first];
  for (let i = 1; i < count && anchorOffsets.length > 1; i++) {
    const anchor = index.anchorIndexForOffset(start + Math.floor(((size - start) / count) * i));
    if (anchor > cuts[cuts.length - 1] && anchorOffsets[anchor] < size) cuts.push(anchor);
  }
  const ranges: LineRange[] = [];
  cuts.forEach((anchor, k) => {
    const isLast = k === cuts.length - 1;
    const startByte = anchorOffsets[anchor];
    const endByte = isLast ? size : anchorOffsets[cuts[k + 1]];
    if (endByte <= startByte) return;
    const startLine = anchorLines[anchor];
    // Every line holds at least one byte, but for the last one.
    const endLine = isLast ? startLine + (endByte - startByte) + 1 : anchorLines[cuts[k + 1]];
    ranges.push({ startByte, endByte, startLine, endLine });
  });
  return ranges;
}

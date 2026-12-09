import { SparseLineIndex } from "./SparseLineIndex";

const minParallelBytes = 16 * 1024 * 1024;
const minBytesPerWorker = 4 * 1024 * 1024;

export interface ByteRange {
  startByte: number;
  endByte: number;
}

export interface LineRange extends ByteRange {
  startLine: number;
}

/** How many workers share a file: the setting (0 means one per core), never
 *  more than the cores, one below 16 MB, at least 4 MB each. */
export function workerCount(size: number, requested: number, cores: number): number {
  let count = !requested || requested <= 0 ? cores : Math.min(requested, cores);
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

/** Ranges that start on index anchors, so each worker knows the exact number
 *  of its first line without scanning; anchors evenly spaced by count
 *  balance the load as long as line lengths are even. */
export function splitByAnchors(index: SparseLineIndex, size: number, count: number): LineRange[] {
  const offsets = index.offsets;
  if (count <= 1 || offsets.length <= 1) return [{ startByte: 0, endByte: size, startLine: 0 }];
  const lastAnchor = offsets.length - 1;
  const ranges: LineRange[] = [];
  let previous = 0;
  for (let i = 1; i <= count; i++) {
    const isLast = i === count;
    const anchor = isLast ? lastAnchor : Math.floor((i * lastAnchor) / count);
    if (anchor <= previous) continue;
    const startByte = offsets[previous];
    const endByte = isLast ? size : offsets[anchor];
    if (endByte > startByte) ranges.push({ startByte, endByte, startLine: previous * index.step });
    previous = anchor;
  }
  return ranges;
}

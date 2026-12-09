import { SparseLineIndex } from "./SparseLineIndex";

/** What one index worker found in its byte range: the start of every line
 *  whose line feed lies in the range, in file order. */
export interface SegmentLineStarts {
  count: number;
  lineStarts: Float64Array;
}

/** Fills `index` from the segments of a file of `size` bytes, in file
 *  order. The k-th line feed of the file starts line k + 1, so the anchor of
 *  line a × step is global entry a × step − 1: picked on the fly, the whole
 *  list of line starts is never put together. */
export function mergeLineStarts(
  index: SparseLineIndex,
  segments: SegmentLineStarts[],
  lastByte: number,
  size: number,
): void {
  index.offsets.length = 1;
  index.offsets[0] = 0;
  let lineFeeds = 0;
  let nextTarget = index.step - 1;
  for (const { count, lineStarts } of segments) {
    while (nextTarget < lineFeeds + count) {
      index.offsets.push(lineStarts[nextTarget - lineFeeds]);
      nextTarget += index.step;
    }
    lineFeeds += count;
  }
  let totalLines = lineFeeds;
  if (lastByte !== 0x0a) {
    totalLines += 1;
    index.hasTrailingLine = true;
  }
  index.totalLines = totalLines;
  index.eofOffset = size;
}

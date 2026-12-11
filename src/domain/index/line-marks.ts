import { SparseLineIndex } from "./SparseLineIndex";
import { ByteRange } from "./worker-plan";

/** Known line starts of a byte range: the file offset and the number of
 *  each line, ascending. */
export interface LineMarks {
  offsets: Float64Array;
  lines: Float64Array;
}

/** The index anchors in [startByte, endByte): a worker that knows them
 *  counts line feeds only from the last one before a hit. Views of shared
 *  memory: O(1), and nothing is copied on the way to the worker. */
export function lineMarksWithin(index: SparseLineIndex, range: ByteRange): LineMarks {
  const first = index.anchorIndexForOffset(range.startByte);
  const end = index.anchorIndexForOffset(Math.max(range.startByte, range.endByte - 1)) + 1;
  return { offsets: index.anchorOffsets.subarray(first, end), lines: index.anchorLines.subarray(first, end) };
}

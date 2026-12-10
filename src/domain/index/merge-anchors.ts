import { IndexScan } from "./SparseLineIndex";

/** One worker's share: its line feeds, and the start of the line after
 *  every `step`-th of them. */
export interface SegmentAnchors {
  count: number;
  anchors: Float64Array;
}

/** The k-th anchor of a share starts line base + k × step, base being the
 *  line feeds of the shares before it. */
export function mergeAnchors(
  segments: readonly SegmentAnchors[],
  step: number,
  size: number,
): Omit<IndexScan, "size" | "endsWithNewline"> {
  const anchorLines = [0];
  const anchorOffsets = [0];
  let base = 0;
  for (const { count, anchors } of segments) {
    for (let k = 0; k < anchors.length; k++) {
      // A line feed that is the file's last byte starts no line.
      if (anchors[k] >= size) break;
      anchorLines.push(base + (k + 1) * step);
      anchorOffsets.push(anchors[k]);
    }
    base += count;
  }
  return { anchorLines, anchorOffsets, newlineCount: base };
}

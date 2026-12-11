import { IndexScan, newAnchors } from "./SparseLineIndex";

/** One worker's share: its line feeds, and the start of the line after
 *  every `step`-th of them. */
export interface SegmentAnchors {
  count: number;
  anchors: Float64Array;
}

/** A line feed that is the file's last byte starts no line. */
function keptAnchors(anchors: Float64Array, size: number): number {
  let kept = 0;
  while (kept < anchors.length && anchors[kept] < size) kept++;
  return kept;
}

/** The k-th anchor of a share starts line base + k × step, base being the
 *  line feeds of the shares before it. */
export function mergeAnchors(
  segments: readonly SegmentAnchors[],
  step: number,
  size: number,
): Omit<IndexScan, "size" | "endsWithNewline"> {
  const kept = segments.map(({ anchors }) => keptAnchors(anchors, size));
  const total = kept.reduce((sum, count) => sum + count, 1);
  const anchorLines = newAnchors(total);
  const anchorOffsets = newAnchors(total);
  let at = 1;
  let base = 0;
  segments.forEach(({ count, anchors }, i) => {
    for (let k = 0; k < kept[i]; k++, at++) {
      anchorLines[at] = base + (k + 1) * step;
      anchorOffsets[at] = anchors[k];
    }
    base += count;
  });
  return { anchorLines, anchorOffsets, newlineCount: base };
}

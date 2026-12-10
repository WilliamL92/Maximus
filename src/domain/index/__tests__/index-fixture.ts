import { SegmentAnchors, mergeAnchors } from "../merge-anchors";
import { SparseLineIndex } from "../SparseLineIndex";

/** What an index worker reports for `text`, its first byte at `base`. */
function segmentOf(text: string, base: number, step: number): SegmentAnchors {
  const anchors: number[] = [];
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "\n") continue;
    count++;
    if (count % step === 0) anchors.push(base + i + 1);
  }
  return { count, anchors: Float64Array.from(anchors) };
}

/** The index of ASCII `text`, its bytes shared by two workers at `cut`. */
export function indexOf(text: string, step: number, cut = text.length): SparseLineIndex {
  const index = new SparseLineIndex(step);
  const segments = [segmentOf(text.slice(0, cut), 0, index.step), segmentOf(text.slice(cut), cut, index.step)];
  index.install({ ...mergeAnchors(segments, index.step, text.length), size: text.length, endsWithNewline: text.endsWith("\n") });
  return index;
}

/** Lines of five bytes: line i starts at 5 × i. */
export function fixedLines(count: number): string {
  return Array.from({ length: count }, (_, i) => `l${String(i).padStart(3, "0")}\n`).join("");
}

/** True when every anchor is the start of the line it names in `text`. */
export function anchorsHold(index: SparseLineIndex, text: string): boolean {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return index.anchorLines.every((line, k) => starts[line] === index.anchorOffsets[k]);
}

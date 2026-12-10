import { EditOverlay } from "./EditOverlay";
import { walkVirtualLines } from "./overlay-walk";

/** Where a virtual line comes from: original line `origLine` itself
 *  (`insertOffset` -1) or the line inserted before it at `insertOffset`. */
export interface LinePosition {
  origLine: number;
  insertOffset: number;
}

export type ReadOriginalLine = (origLine: number) => Promise<string>;
export type ReadOriginalRange = (origStart: number, count: number) => Promise<string[]>;

/** Original lines further apart than this are read separately: reading
 *  across a deleted block of millions of lines would be absurd. */
const readMergeGap = 256;

/** The source of a virtual line, numbered after the edits; null past the
 *  end. O(edits); the identity while no line was added or removed. */
export function virtualToOrig(overlay: EditOverlay, virtualLine: number, originalTotal: number): LinePosition | null {
  if (!(virtualLine >= 0)) return null;
  if (!overlay.hasStructure()) return virtualLine < originalTotal ? { origLine: virtualLine, insertOffset: -1 } : null;
  let found: LinePosition | null = null;
  walkVirtualLines(overlay, { from: virtualLine, to: virtualLine + 1, originalTotal }, (origLine, insertOffset) => {
    found = { origLine, insertOffset };
  });
  return found;
}

/** The number shown for original line `origLine`, after the lines added and
 *  removed before it; null once it is deleted. O(edits). */
export function origToVirtual(overlay: EditOverlay, origLine: number): number | null {
  if (!overlay.hasStructure()) return origLine;
  if (overlay.isDeleted(origLine)) return null;
  let virtual = origLine;
  for (const key of overlay.insertionKeys()) {
    if (key > origLine) break;
    virtual += overlay.insertions.get(key)?.length ?? 0;
  }
  const { deletions } = overlay;
  for (let range = 0; range < deletions.rangeCount && deletions.startAt(range) < origLine; range++) {
    virtual -= Math.min(deletions.endAt(range), origLine) - deletions.startAt(range);
  }
  return virtual;
}

/** The text of one virtual line; `readOriginal` supplies unedited lines. */
export async function readVirtualLine(
  overlay: EditOverlay,
  virtualLine: number,
  original: { total: number; read: ReadOriginalLine },
): Promise<string> {
  const position = virtualToOrig(overlay, virtualLine, original.total);
  if (!position) throw new Error(`virtual line ${virtualLine} out of range`);
  if (position.insertOffset >= 0) {
    const inserted = overlay.insertedLine(position.origLine, position.insertOffset);
    if (inserted === undefined) throw new Error("inconsistent overlay");
    return inserted;
  }
  return overlay.patchOf(position.origLine) ?? original.read(position.origLine);
}

/** Virtual lines [start, end). The overlay is read at once, before any
 *  I/O, so the result is one consistent picture even if an edit lands
 *  while the file is read; then one read per run of original lines that
 *  show, so a deleted block inside the window is never read. */
export async function applyToVirtualRange(
  overlay: EditOverlay,
  range: { start: number; end: number; originalTotal: number },
  readOriginal: ReadOriginalRange,
): Promise<string[]> {
  const out: string[] = [];
  const waiting: number[] = [];
  const origLines: number[] = [];
  const window = { from: range.start, to: range.end, originalTotal: range.originalTotal };
  walkVirtualLines(overlay, window, (origLine, insertOffset) => {
    const text = insertOffset >= 0 ? (overlay.insertedLine(origLine, insertOffset) ?? "") : overlay.patchOf(origLine);
    if (text === undefined) {
      waiting.push(out.length);
      origLines.push(origLine);
    }
    out.push(text ?? "");
  });
  let runStart = 0;
  for (let k = 1; k <= origLines.length; k++) {
    if (k < origLines.length && origLines[k] - origLines[k - 1] <= readMergeGap) continue;
    const first = origLines[runStart];
    const lines = await readOriginal(first, origLines[k - 1] - first + 1);
    for (let j = runStart; j < k; j++) {
      const text = lines[origLines[j] - first];
      if (text !== undefined) out[waiting[j]] = text;
    }
    runStart = k;
  }
  return out;
}

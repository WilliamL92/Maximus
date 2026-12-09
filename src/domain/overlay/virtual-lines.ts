import { EditOverlay } from "./EditOverlay";

/** Where a virtual line comes from: original line `origLine` itself
 *  (`insertOffset` -1) or the line inserted before it at `insertOffset`. */
export interface LinePosition {
  origLine: number;
  insertOffset: number;
}

type ReadOriginalLine = (origLine: number) => Promise<string>;

/** The file's own lines: how many, and how to read one. */
export interface OriginalLines {
  total: number;
  read: ReadOriginalLine;
}
export type ReadOriginalRange = (origStart: number, count: number) => Promise<string[]>;

/** Maps a virtual line (numbered after the edits) to its source, or null
 *  past the end. O(edited lines): stretches between edits map one to one. */
export function virtualToOrig(overlay: EditOverlay, virtualLine: number, originalTotal: number): LinePosition | null {
  if (virtualLine < 0) return null;
  let orig = 0;
  let virtual = 0;
  for (const line of overlay.interestingLines()) {
    const gap = line - orig;
    if (virtualLine < virtual + gap) return { origLine: orig + (virtualLine - virtual), insertOffset: -1 };
    virtual += gap;
    const inserted = overlay.insertedBefore(line);
    if (inserted) {
      if (virtualLine < virtual + inserted.length) return { origLine: line, insertOffset: virtualLine - virtual };
      virtual += inserted.length;
    }
    if (!overlay.isDeleted(line)) {
      if (virtualLine === virtual) return { origLine: line, insertOffset: -1 };
      virtual += 1;
    }
    orig = line + 1;
  }
  const gap = originalTotal - orig;
  return virtualLine < virtual + gap ? { origLine: orig + (virtualLine - virtual), insertOffset: -1 } : null;
}

/** The text of one virtual line; `readOriginal` supplies unedited lines. */
export async function readVirtualLine(overlay: EditOverlay, virtualLine: number, original: OriginalLines): Promise<string> {
  const position = virtualToOrig(overlay, virtualLine, original.total);
  if (!position) throw new Error(`virtual line ${virtualLine} out of range`);
  if (position.insertOffset >= 0) {
    const inserted = overlay.insertedBefore(position.origLine)?.[position.insertOffset];
    if (inserted === undefined) throw new Error("inconsistent overlay");
    return inserted;
  }
  return overlay.patchOf(position.origLine) ?? original.read(position.origLine);
}

/** The original lines that virtual lines `start` to `end` excluded cover. */
function coverage(overlay: EditOverlay, start: number, end: number, originalTotal: number): { base: number; stop: number } | null {
  const first = virtualToOrig(overlay, start, originalTotal);
  const last = virtualToOrig(overlay, end - 1, originalTotal);
  if (!first && !last) return null;
  const base = first?.origLine ?? 0;
  const stop = Math.min(originalTotal, (last?.origLine ?? Math.max(originalTotal - 1, 0)) + 1);
  return stop > base ? { base, stop } : null;
}

/** Virtual lines `start` to `end` excluded, reading the original lines they
 *  cover in one call. */
export async function applyToVirtualRange(
  overlay: EditOverlay,
  range: { start: number; end: number; originalTotal: number },
  readOriginal: ReadOriginalRange,
): Promise<string[]> {
  const { start, end, originalTotal } = range;
  if (end <= start) return [];
  const covered = coverage(overlay, start, end, originalTotal);
  const base = covered?.base ?? 0;
  const originals = covered ? await readOriginal(base, covered.stop - base) : [];
  const out: string[] = [];
  for (let virtual = start; virtual < end; virtual++) {
    const position = virtualToOrig(overlay, virtual, originalTotal);
    if (!position) break;
    if (position.insertOffset >= 0) out.push(overlay.insertedBefore(position.origLine)?.[position.insertOffset] ?? "");
    else out.push(overlay.patchOf(position.origLine) ?? originals[position.origLine - base] ?? "");
  }
  return out;
}

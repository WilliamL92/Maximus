import { EditOverlay } from "./EditOverlay";
import { LinePosition } from "./virtual-lines";

/** Drops original lines [start, end) and their patches. */
function dropOriginal(overlay: EditOverlay, start: number, end: number): void {
  if (end - start === 1) overlay.patches.delete(start);
  else for (const key of overlay.patches.keys()) if (key >= start && key < end) overlay.patches.delete(key);
  overlay.deletions.addRange(start, end);
}

/** Drops what follows `first` up to `last` included, on one key: in
 *  virtual order a key gives its inserted lines, then its original line. */
function dropWithinKey(overlay: EditOverlay, first: LinePosition, last: LinePosition): void {
  const inserted = overlay.insertions.get(first.origLine);
  if (first.insertOffset < 0 || !inserted) return;
  if (last.insertOffset >= 0) {
    inserted.splice(first.insertOffset + 1, last.insertOffset - first.insertOffset);
    return;
  }
  inserted.length = Math.min(inserted.length, first.insertOffset + 1);
  dropOriginal(overlay, first.origLine, first.origLine + 1);
}

/** Drops what follows `first` up to `last` included, across keys. */
function dropAcrossKeys(overlay: EditOverlay, first: LinePosition, last: LinePosition): void {
  const o1 = first.origLine;
  const o2 = last.origLine;
  if (first.insertOffset >= 0) {
    const inserted = overlay.insertions.get(o1);
    if (inserted) inserted.length = Math.min(inserted.length, first.insertOffset + 1);
    dropOriginal(overlay, o1, o1 + 1);
  }
  if (o2 > o1 + 1) {
    for (const key of overlay.insertions.keys()) if (key > o1 && key < o2) overlay.insertions.delete(key);
    dropOriginal(overlay, o1 + 1, o2);
  }
  if (last.insertOffset < 0) {
    overlay.insertions.delete(o2);
    dropOriginal(overlay, o2, o2 + 1);
    return;
  }
  const inserted = overlay.insertions.get(o2);
  if (!inserted) return;
  inserted.splice(0, last.insertOffset + 1);
  if (inserted.length === 0) overlay.insertions.delete(o2);
}

/** The new lines after the first one follow it in virtual order: ahead of
 *  what is inserted before the next original line, or right after the
 *  inserted line they split. Arrays are joined with concat: spreading a
 *  paste of a million lines would overflow the stack. */
function insertTail(overlay: EditOverlay, first: LinePosition, tail: string[]): void {
  if (first.insertOffset < 0) {
    const existing = overlay.insertions.get(first.origLine + 1);
    overlay.insertions.set(first.origLine + 1, existing ? tail.concat(existing) : tail);
    return;
  }
  const inserted = overlay.insertions.get(first.origLine) ?? [];
  const cut = first.insertOffset + 1;
  overlay.insertions.set(first.origLine, inserted.slice(0, cut).concat(tail, inserted.slice(cut)));
}

/** `first` receives newLines[0], every virtual line after it up to `last`
 *  included goes, and the other new lines come right after `first`. The
 *  work follows the edits inside the range, not the lines it spans. */
export function applyRangeEdit(overlay: EditOverlay, first: LinePosition, last: LinePosition, newLines: string[]): void {
  if (first.insertOffset < 0) overlay.setLine(first.origLine, newLines[0]);
  else overlay.setInsertedLine(first.origLine, first.insertOffset, newLines[0]);
  if (first.origLine === last.origLine) dropWithinKey(overlay, first, last);
  else dropAcrossKeys(overlay, first, last);
  if (newLines.length > 1) insertTail(overlay, first, newLines.slice(1));
  overlay.changed();
}

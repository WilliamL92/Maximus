import { IndexShift } from "../index/patch-sparse-index";

/** One replaced byte range of the file, as the save writes it. */
export interface PlannedEdit {
  /** [start, end) in the file before the save. */
  start: number;
  end: number;
  data: Uint8Array;
  removedLines: number;
  addedLines: number;
  /** The text of one edited line: a candidate for an in-place write. */
  patch: boolean;
}

export function countLineFeeds(bytes: Uint8Array): number {
  let count = 0;
  for (let at = bytes.indexOf(0x0a); at !== -1; at = bytes.indexOf(0x0a, at + 1)) count++;
  return count;
}

/** The plan in file order. A plan with overlapping, unordered or out of
 *  bounds ranges must never reach the disk. */
export function checkedPlan(edits: PlannedEdit[], eof: number): PlannedEdit[] {
  edits.sort((a, b) => a.start - b.start || a.end - a.start - (b.end - b.start));
  edits.forEach((edit, i) => {
    if (i > 0 && edit.start < edits[i - 1].end) throw new Error("Internal error: inconsistent edit plan.");
    if (edit.start < 0 || edit.end < edit.start || edit.end > eof) throw new Error("Internal error: edit out of bounds.");
  });
  return edits;
}

/** Every edit is one line's text of the same byte length: nothing moves. */
export function canWriteInPlace(edits: readonly PlannedEdit[]): boolean {
  if (edits.length === 0) return false;
  return edits.every((edit) => edit.patch && edit.addedLines === 0 && edit.data.length === edit.end - edit.start);
}

/** How the plan moves offsets and lines, for the index; and the new size. */
export function shiftsOf(edits: readonly PlannedEdit[], sourceSize: number): { shifts: IndexShift[]; expectedSize: number } {
  const shifts: IndexShift[] = [];
  let expectedSize = sourceSize;
  for (const edit of edits) {
    const deltaBytes = edit.data.length - (edit.end - edit.start);
    const deltaLines = edit.addedLines - edit.removedLines;
    expectedSize += deltaBytes;
    if (deltaBytes !== 0 || deltaLines !== 0) shifts.push({ start: edit.start, end: edit.end, deltaBytes, deltaLines });
  }
  return { shifts, expectedSize };
}

/** Lines take their neighbour's terminator `eol`. After a bare last line
 *  they give it the one it lacks (unless deleted), and the new last line
 *  has none, as the file had. */
export function insertedText(lines: readonly string[], eol: string, after: { bareLast: boolean; lastSurvives: boolean }): string {
  if (!after.bareLast) return lines.join(eol) + eol;
  return (after.lastSurvives ? eol : "") + lines.join(eol);
}

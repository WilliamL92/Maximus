import { PartialLineError, StaleRangeError } from "../errors/MaximusError";
import { EditOverlay, OverlayDelta } from "./EditOverlay";
import { applyRangeEdit } from "./range-edit";
import { LinePosition, ReadOriginalLine, readVirtualLine, virtualToOrig } from "./virtual-lines";

/** A virtual range: from (fromLine, fromCol) up to (toLine, toCol) excluded. */
export interface VirtualRange {
  fromLine: number;
  fromCol: number;
  toLine: number;
  toCol: number;
}

export interface RangeEdit {
  range: VirtualRange;
  replacement: string;
  /** What the webview believes the first and last lines hold. */
  expect?: { from?: string; to?: string };
}

export interface RangeEditResult {
  /** Where the inserted text ends. */
  caretLine: number;
  caretCol: number;
  /** The column of the first line where the edit starts, clamped. */
  startCol: number;
  /** The overlay on the keys the edit touched, before and after it. */
  before: OverlayDelta;
  after: OverlayDelta;
}

interface RangeEnd {
  text: string;
  partial?: PartialLineError;
}

/** A partly loaded end line is fine as long as the edit keeps none of it. */
async function readEnd(overlay: EditOverlay, line: number, original: { total: number; read: ReadOriginalLine }): Promise<RangeEnd> {
  try {
    return { text: await readVirtualLine(overlay, line, original) };
  } catch (error) {
    if (error instanceof PartialLineError) return { text: error.shown, partial: error };
    throw error;
  }
}

/** Nothing changes when an end does not hold what was expected, or when a
 *  partly loaded line would be kept in part: it must be taken whole, from
 *  its first column or through the end of what is shown. */
function checkEnds(edit: RangeEdit, from: RangeEnd, to: RangeEnd): void {
  const { fromCol, toCol } = edit.range;
  if (edit.expect?.from !== undefined && edit.expect.from !== from.text) throw new StaleRangeError();
  if (edit.expect?.to !== undefined && edit.expect.to !== to.text) throw new StaleRangeError();
  if (from.partial && fromCol > 0) throw from.partial;
  if (to.partial && toCol < to.text.length) throw to.partial;
}

function endsOf(overlay: EditOverlay, range: VirtualRange, total: number): { first: LinePosition; last: LinePosition } {
  const first = virtualToOrig(overlay, range.fromLine, total);
  const last = range.fromLine === range.toLine ? first : virtualToOrig(overlay, range.toLine, total);
  if (!first || !last) throw new Error("range out of bounds");
  return { first, last };
}

/** Replaces a range with text that may hold line feeds; a StaleRangeError,
 *  nothing changed, when the ends do not hold what was expected. */
export async function replaceVirtualRange(
  overlay: EditOverlay,
  original: { total: number; read: ReadOriginalLine },
  edit: RangeEdit,
): Promise<RangeEditResult> {
  const { fromLine, fromCol, toLine, toCol } = edit.range;
  if (toLine < fromLine || (toLine === fromLine && toCol < fromCol)) throw new Error("invalid range");
  const from = await readEnd(overlay, fromLine, original);
  const to = fromLine === toLine ? from : await readEnd(overlay, toLine, original);
  checkEnds(edit, from, to);
  const before = from.text.slice(0, Math.min(fromCol, from.text.length));
  const after = to.text.slice(Math.min(toCol, to.text.length));
  const newLines = (before + edit.replacement + after).split("\n");
  // Both ends resolved after the reads and before any change: from here
  // on, everything is synchronous.
  const { first, last } = endsOf(overlay, edit.range, original.total);
  // Every key the edit can touch lies in first..max(last, first + 1).
  const lo = first.origLine;
  const hi = Math.max(last.origLine, first.origLine + 1);
  const beforeDelta = overlay.captureDelta(lo, hi);
  try {
    applyRangeEdit(overlay, first, last, newLines);
  } catch (error) {
    overlay.restoreDelta(beforeDelta);
    throw error;
  }
  const caretCol = newLines[newLines.length - 1].length - after.length;
  const caretLine = fromLine + newLines.length - 1;
  return { caretLine, caretCol, startCol: before.length, before: beforeDelta, after: overlay.captureDelta(lo, hi) };
}

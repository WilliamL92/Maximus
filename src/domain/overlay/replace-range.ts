import { EditOverlay } from "./EditOverlay";
import { LinePosition, OriginalLines, readVirtualLine, virtualToOrig } from "./virtual-lines";

/** A virtual range: from (fromLine, fromCol) up to (toLine, toCol) excluded. */
export interface VirtualRange {
  fromLine: number;
  fromCol: number;
  toLine: number;
  toCol: number;
}

export interface Caret {
  caretLine: number;
  caretCol: number;
}

/** Positions of the virtual lines in the range, read before any change
 *  shifts the numbering. */
function positionsOf(overlay: EditOverlay, range: VirtualRange, originalTotal: number): LinePosition[] {
  const positions: LinePosition[] = [];
  for (let line = range.fromLine; line <= range.toLine; line++) {
    const position = virtualToOrig(overlay, line, originalTotal);
    if (!position) break;
    positions.push(position);
  }
  if (positions.length === 0) throw new Error("range out of bounds");
  return positions;
}

function dropLines(overlay: EditOverlay, positions: LinePosition[]): void {
  const insertedToDrop = new Map<number, number[]>();
  for (const position of positions) {
    if (position.insertOffset === -1) overlay.deleteLine(position.origLine);
    else insertedToDrop.set(position.origLine, [...(insertedToDrop.get(position.origLine) ?? []), position.insertOffset]);
  }
  for (const [line, offsets] of insertedToDrop) overlay.removeInserted(line, offsets);
}

/** Replaces `range` with `replacement`, which may hold line feeds, and
 *  returns where the caret lands: the end of the inserted text. */
export async function replaceVirtualRange(
  overlay: EditOverlay,
  original: OriginalLines,
  range: VirtualRange,
  replacement: string,
): Promise<Caret> {
  const { fromLine, fromCol, toLine, toCol } = range;
  if (toLine < fromLine || (toLine === fromLine && toCol < fromCol)) throw new Error("invalid range");
  const fromText = await readVirtualLine(overlay, fromLine, original);
  const toText = fromLine === toLine ? fromText : await readVirtualLine(overlay, toLine, original);
  const before = fromText.slice(0, Math.min(fromCol, fromText.length));
  const after = toText.slice(Math.min(toCol, toText.length));
  const newLines = (before + replacement + after).split("\n");
  const [first, ...rest] = positionsOf(overlay, range, original.total);

  if (first.insertOffset === -1) overlay.setLine(first.origLine, newLines[0]);
  else overlay.setInserted(first.origLine, first.insertOffset, newLines[0]);
  dropLines(overlay, rest);
  // New lines follow the first one in virtual order: ahead of what is
  // already inserted before the next original line, or right after the
  // inserted line they split.
  const tail = newLines.slice(1);
  if (tail.length > 0 && first.insertOffset === -1) overlay.insertAt(first.origLine + 1, 0, tail);
  else if (tail.length > 0) overlay.insertAt(first.origLine, first.insertOffset + 1, tail);

  return {
    caretLine: fromLine + newLines.length - 1,
    caretCol: newLines[newLines.length - 1].length - after.length,
  };
}

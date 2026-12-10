import { DeleteDirection } from "./edit-plan";
import { comparePositions, RangeEdit, TextPosition, TextRange } from "./TextPosition";

export type MultiKey =
  | { readonly insert: string }
  | { readonly remove: DeleteDirection }
  | { readonly insertEach: readonly string[] }
  /** A line pasted above the line of each caret that selects nothing, the
   *  caret moving down with its line; over each selection. */
  | { readonly insertAbove: string }
  /** Each selection, or the whole line of a caret that selects nothing. */
  | { readonly cut: true };

export type CaretKey = Exclude<MultiKey, { readonly insertEach: readonly string[] }>;

/** A length is null when the line is not cached. */
export interface KnownLines {
  lengthOf(line: number): number | null;
  readonly totalLines: number;
}

/** What a caret does: its edit (none where there is nothing to delete),
 *  where it stands, and whether it stays with its text instead of landing
 *  at the end of its edit. */
export interface CaretEdit {
  edit: RangeEdit | null;
  at: TextPosition;
  keeps?: boolean;
}

/** Null while a line it needs is not cached. */
export function editAt(span: TextRange, key: CaretKey, lines: KnownLines): CaretEdit | null {
  const fromLength = lines.lengthOf(span.fromLine);
  const toLength = span.toLine === span.fromLine ? fromLength : lines.lengthOf(span.toLine);
  if (fromLength === null || toLength === null) return null;
  const at = { line: span.fromLine, col: Math.min(span.fromCol, fromLength) };
  const to = { line: span.toLine, col: Math.min(span.toCol, toLength) };
  const selects = comparePositions(at, to) !== 0;
  if ("insert" in key) return { edit: edit(at, to, key.insert), at };
  if ("insertAbove" in key) {
    const lineStart = { line: at.line, col: 0 };
    return selects ? { edit: edit(at, to, key.insertAbove), at } : { edit: edit(lineStart, lineStart, key.insertAbove), at, keeps: true };
  }
  if (selects) return { edit: edit(at, to, ""), at };
  if ("cut" in key) return { edit: lineCut(at.line, toLength, lines), at };
  return { edit: removeAt(at, key.remove, toLength, lines), at };
}

function edit(from: TextPosition, to: TextPosition, replacement: string): RangeEdit {
  return { fromLine: from.line, fromCol: from.col, toLine: to.line, toCol: to.col, replacement };
}

function removeAt(at: TextPosition, direction: DeleteDirection, length: number, lines: KnownLines): RangeEdit | null {
  if (direction === "forward") {
    if (at.col < length) return edit(at, { line: at.line, col: at.col + 1 }, "");
    const joins = at.line < lines.totalLines - 1 && lines.lengthOf(at.line + 1) !== null;
    return joins ? edit(at, { line: at.line + 1, col: 0 }, "") : null;
  }
  if (at.col > 0) return edit({ line: at.line, col: at.col - 1 }, at, "");
  const previous = at.line > 0 ? lines.lengthOf(at.line - 1) : null;
  return previous === null ? null : edit({ line: at.line - 1, col: previous }, at, "");
}

/** As VS Code cuts the line of a caret selecting nothing: with its line
 *  feed, or the one before it on the last line. */
function lineCut(line: number, length: number, lines: KnownLines): RangeEdit | null {
  if (line < lines.totalLines - 1) return edit({ line, col: 0 }, { line: line + 1, col: 0 }, "");
  const previous = line > 0 ? lines.lengthOf(line - 1) : null;
  if (previous !== null) return edit({ line: line - 1, col: previous }, { line, col: length }, "");
  return line === 0 && length > 0 ? edit({ line, col: 0 }, { line, col: length }, "") : null;
}

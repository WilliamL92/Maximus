import { LineCache } from "./LineCache";
import { RangeEdit, TextPosition, TextRange } from "./TextPosition";

export type DeleteDirection = "backward" | "forward";

/** How a keystroke reaches the host: a `range` edit when the line count may
 *  change, a whole `line` otherwise, a `fetch` of a line it needs first, or
 *  `none` when there is nothing to delete. */
export type EditPlan =
  | { readonly kind: "range"; readonly edit: RangeEdit }
  | {
      readonly kind: "line";
      readonly line: number;
      readonly content: string;
      /** What the line held: the host checks it. */
      readonly prev: string;
      readonly caretCol: number | null;
    }
  | { readonly kind: "fetch"; readonly start: number; readonly end: number }
  | { readonly kind: "none" };

const none: EditPlan = { kind: "none" };

export function planInsert(text: string, head: TextPosition, selection: TextRange | null, lines: LineCache): EditPlan {
  if (selection || text.indexOf("\n") !== -1) {
    const span = selection ?? { fromLine: head.line, fromCol: head.col, toLine: head.line, toCol: head.col };
    return { kind: "range", edit: { ...span, replacement: text } };
  }
  const current = lines.get(head.line);
  if (current === undefined) return fetchLine(head.line);
  // The caret may have been put at the end of the line before its text was known.
  const col = Math.min(head.col, current.length);
  const content = current.slice(0, col) + text + current.slice(col);
  return { kind: "line", line: head.line, content, prev: current, caretCol: col + text.length };
}

/** Deleting across a line break joins two lines: a `range` edit, as in VS Code. */
export function planDelete(
  direction: DeleteDirection,
  head: TextPosition,
  selection: TextRange | null,
  lines: LineCache,
): EditPlan {
  if (selection) return { kind: "range", edit: { ...selection, replacement: "" } };
  const text = lines.get(head.line);
  if (text === undefined) return fetchLine(head.line);
  const at = { line: head.line, col: Math.min(head.col, text.length) };
  return direction === "backward" ? deleteBackward(at, text, lines) : deleteForward(at, text, lines);
}

function deleteBackward({ line, col }: TextPosition, text: string, lines: LineCache): EditPlan {
  if (col !== 0) {
    return { kind: "line", line, content: text.slice(0, col - 1) + text.slice(col), prev: text, caretCol: col - 1 };
  }
  if (line === 0) return none;
  const previous = lines.get(line - 1);
  if (previous === undefined) return fetchLine(line - 1);
  return join(line - 1, previous.length);
}

function deleteForward({ line, col }: TextPosition, text: string, lines: LineCache): EditPlan {
  if (col < text.length) {
    return { kind: "line", line, content: text.slice(0, col) + text.slice(col + 1), prev: text, caretCol: null };
  }
  if (line >= lines.totalLines - 1) return none;
  if (lines.get(line + 1) === undefined) return fetchLine(line + 1);
  return join(line, col);
}

function join(line: number, col: number): EditPlan {
  return { kind: "range", edit: { fromLine: line, fromCol: col, toLine: line + 1, toCol: 0, replacement: "" } };
}

function fetchLine(line: number): EditPlan {
  return { kind: "fetch", start: line, end: line + 1 };
}

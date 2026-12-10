import { DeleteDirection } from "./edit-plan";
import { LineCache } from "./LineCache";
import { comparePositions, RangeEdit, TextPosition, TextRange } from "./TextPosition";

/** A key typed with several carets: text to insert, or a deletion. */
export type MultiKey = { readonly insert: string } | { readonly remove: DeleteDirection };

export type MultiEditPlan =
  /** `edits` in the order to send them, from the end of the file up, so
   *  none moves the text of one still to come; `carets` where each caret
   *  lands, in the order of the spans. */
  | { readonly kind: "edits"; readonly edits: RangeEdit[]; readonly carets: TextPosition[] }
  /** Lines to load first: the key is dropped, as with a single caret. */
  | { readonly kind: "fetch"; readonly lines: number[] };

type LengthOf = (line: number) => number | null;

/** What a caret does: its edit (none where there is nothing to delete),
 *  and where it stands. */
interface CaretEdit {
  edit: RangeEdit | null;
  at: TextPosition;
}

interface Group {
  edit: RangeEdit;
  carets: number[];
}

/** The same key at every caret, as in VS Code. `spans` are what the carets
 *  select, empty where a caret selects nothing. */
export function planMultiEdit(spans: readonly TextRange[], key: MultiKey, lines: LineCache): MultiEditPlan {
  const missing = new Set<number>();
  const lengthOf: LengthOf = (line) => {
    const length = lines.lengthOf(line);
    if (length === null) missing.add(line);
    return length;
  };
  const edits = spans.map((span) => editAt(span, key, lengthOf, lines.totalLines));
  if (missing.size > 0) return { kind: "fetch", lines: [...missing] };
  return follow(edits.filter((edit): edit is CaretEdit => edit !== null));
}

function editAt(span: TextRange, key: MultiKey, lengthOf: LengthOf, totalLines: number): CaretEdit | null {
  const fromLength = lengthOf(span.fromLine);
  const toLength = span.toLine === span.fromLine ? fromLength : lengthOf(span.toLine);
  if (fromLength === null || toLength === null) return null;
  const at = { line: span.fromLine, col: Math.min(span.fromCol, fromLength) };
  const to = { line: span.toLine, col: Math.min(span.toCol, toLength) };
  if ("insert" in key) return { edit: edit(at, to, key.insert), at };
  if (comparePositions(at, to) !== 0) return { edit: edit(at, to, ""), at };
  if (key.remove === "forward") {
    if (at.col < toLength) return { edit: edit(at, { line: at.line, col: at.col + 1 }, ""), at };
    const joins = at.line < totalLines - 1 && lengthOf(at.line + 1) !== null;
    return { edit: joins ? edit(at, { line: at.line + 1, col: 0 }, "") : null, at };
  }
  if (at.col > 0) return { edit: edit({ line: at.line, col: at.col - 1 }, at, ""), at };
  const previous = at.line > 0 ? lengthOf(at.line - 1) : null;
  return { edit: previous === null ? null : edit({ line: at.line - 1, col: previous }, at, ""), at };
}

function edit(from: TextPosition, to: TextPosition, replacement: string): RangeEdit {
  return { fromLine: from.line, fromCol: from.col, toLine: to.line, toCol: to.col, replacement };
}

/** Applies the edits from the last up, moving each caret already placed
 *  past the edit along with its text. */
function follow(caretEdits: readonly CaretEdit[]): MultiEditPlan {
  const carets: Array<TextPosition | null> = caretEdits.map(({ edit, at }) => (edit ? null : at));
  const groups = groupsOf(caretEdits);
  for (const group of groups) {
    const { edit } = group;
    const end = { line: edit.toLine, col: edit.toCol };
    const landed = landing(edit);
    carets.forEach((pos, i) => {
      if (pos && comparePositions(pos, end) >= 0) carets[i] = through(edit, landed, pos);
    });
    for (const i of group.carets) carets[i] = landed;
  }
  return { kind: "edits", edits: groups.map((group) => group.edit), carets: carets.map((pos, i) => pos ?? caretEdits[i].at) };
}

/** The edits from the last to the first; those that overlap become one
 *  (two deletions that meet), shared by their carets. */
function groupsOf(caretEdits: readonly CaretEdit[]): Group[] {
  const sorted = caretEdits
    .map(({ edit }, i) => ({ edit, i }))
    .filter((entry): entry is { edit: RangeEdit; i: number } => entry.edit !== null)
    .sort((a, b) => comparePositions(startOf(a.edit), startOf(b.edit)));
  const groups: Group[] = [];
  for (const { edit, i } of sorted) {
    const last = groups.length > 0 ? groups[groups.length - 1] : null;
    const meets = last !== null && (comparePositions(startOf(edit), endOf(last.edit)) < 0 || comparePositions(startOf(edit), startOf(last.edit)) === 0);
    if (!last || !meets) groups.push({ edit, carets: [i] });
    else {
      const end = comparePositions(endOf(edit), endOf(last.edit)) > 0 ? endOf(edit) : endOf(last.edit);
      last.edit = { ...last.edit, toLine: end.line, toCol: end.col };
      last.carets.push(i);
    }
  }
  return groups.reverse();
}

function startOf(edit: RangeEdit): TextPosition {
  return { line: edit.fromLine, col: edit.fromCol };
}

function endOf(edit: RangeEdit): TextPosition {
  return { line: edit.toLine, col: edit.toCol };
}

/** Where the inserted text ends. */
function landing(edit: RangeEdit): TextPosition {
  const parts = edit.replacement.split("\n");
  const last = parts[parts.length - 1].length;
  return parts.length === 1 ? { line: edit.fromLine, col: edit.fromCol + last } : { line: edit.fromLine + parts.length - 1, col: last };
}

/** Where `pos`, at or past the end of `edit`, stands once it is applied. */
function through(edit: RangeEdit, landed: TextPosition, pos: TextPosition): TextPosition {
  if (pos.line === edit.toLine) return { line: landed.line, col: landed.col + pos.col - edit.toCol };
  return { line: pos.line + landed.line - edit.toLine, col: pos.col };
}

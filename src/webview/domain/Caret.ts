import { LineCache } from "./LineCache";
import { TextPosition, TextRange } from "./TextPosition";

export type SpanVisitor = (line: number, fromCol: number, toCol: number) => void;

/** The editor's own caret and selection: two positions, whatever the size of
 *  the selection, drawn over the rows instead of through a contenteditable. */
export class Caret {
  head: TextPosition | null = null;
  anchor: TextPosition | null = null;
  /** The column vertical moves aim for, so crossing a short line keeps it. */
  preferCol = 0;

  moveHead(pos: TextPosition, extend: boolean, keepPreferCol: boolean): void {
    if (!extend) this.anchor = null;
    else if (this.anchor == null) this.anchor = this.head ?? pos;
    this.head = pos;
    if (!keepPreferCol) this.preferCol = pos.col;
  }

  /** Selects `range`: the anchor at its start, the head at its end. */
  select(range: TextRange): void {
    this.anchor = { line: range.fromLine, col: range.fromCol };
    this.moveHead({ line: range.toLine, col: range.toCol }, true, false);
  }

  /** The selection, start first; null when nothing is selected. */
  range(): TextRange | null {
    const { anchor, head } = this;
    if (!head || !anchor || (anchor.line === head.line && anchor.col === head.col)) return null;
    if (isBefore(anchor, head)) {
      return { fromLine: anchor.line, fromCol: anchor.col, toLine: head.line, toCol: head.col };
    }
    return { fromLine: head.line, fromCol: head.col, toLine: anchor.line, toCol: anchor.col };
  }

  /** What the caret covers: its selection, or an empty span at its head. */
  span(): TextRange {
    const head = this.head ?? { line: 0, col: 0 };
    return this.range() ?? { fromLine: head.line, fromCol: head.col, toLine: head.line, toCol: head.col };
  }

  /** Visits the columns the selection covers on each line of [start, end). */
  forEachSelectedSpan(start: number, end: number, lines: LineCache, visit: SpanVisitor): void {
    const { anchor, head } = this;
    if (!anchor || !head) return;
    const swap = anchor.line > head.line || (anchor.line === head.line && anchor.col > head.col);
    const first = swap ? head : anchor;
    const last = swap ? anchor : head;
    const lastLine = Math.min(end - 1, last.line);
    for (let line = Math.max(start, first.line); line <= lastLine; line++) {
      const fromCol = line === first.line ? first.col : 0;
      // Two columns past the end of a line show its line break as selected.
      const toCol = line === last.line ? last.col : (lines.lengthOf(line) ?? 0) + 2;
      if (toCol > fromCol || line === last.line) visit(line, fromCol, toCol);
    }
  }
}

function isBefore(a: TextPosition, b: TextPosition): boolean {
  return a.line < b.line || (a.line === b.line && a.col < b.col);
}

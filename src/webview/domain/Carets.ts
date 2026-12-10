import { Caret } from "./Caret";
import { comparePositions, TextPosition, TextRange } from "./TextPosition";

interface Span {
  start: TextPosition;
  end: TextPosition;
}

function spanOf(caret: Caret): Span | null {
  const { head, anchor } = caret;
  if (!head) return null;
  if (!anchor || comparePositions(head, anchor) >= 0) return { start: anchor ?? head, end: head };
  return { start: head, end: anchor };
}

/** Two carets on one spot, a caret at the edge of a selection, or two
 *  selections sharing text. */
function overlaps(a: Span, b: Span): boolean {
  const [first, second] = comparePositions(a.start, b.start) <= 0 ? [a, b] : [b, a];
  const gap = comparePositions(second.start, first.end);
  const empty = (span: Span): boolean => comparePositions(span.start, span.end) === 0;
  return gap < 0 || (gap === 0 && (empty(first) || empty(second)));
}

/** Every caret of the view, as in VS Code: the primary one, which the view
 *  follows and Escape keeps, and those Ctrl+D added, in the order they came. */
export class Carets {
  readonly others: Caret[] = [];
  /** Ctrl+D took the word at a lone caret: the next ones match whole
   *  words, case and all, whatever the search bar's toggles say. */
  wordSearch = false;

  constructor(readonly primary: Caret) {}

  get multiple(): boolean {
    return this.others.length > 0;
  }

  all(): Caret[] {
    return [this.primary, ...this.others];
  }

  /** The one added last: the next match is looked for after it. */
  last(): Caret {
    return this.others.length > 0 ? this.others[this.others.length - 1] : this.primary;
  }

  add(range: TextRange): void {
    const caret = new Caret();
    caret.anchor = { line: range.fromLine, col: range.fromCol };
    caret.moveHead({ line: range.toLine, col: range.toCol }, true, false);
    this.others.push(caret);
  }

  /** Back to the primary caret alone; false when it already was. */
  collapse(): boolean {
    this.wordSearch = false;
    if (this.others.length === 0) return false;
    this.others.length = 0;
    return true;
  }

  /** Drops the carets past the end of a file that got shorter. */
  keepWithin(totalLines: number): void {
    const inside = (pos: TextPosition | null): boolean => pos === null || pos.line < totalLines;
    const kept = this.others.filter((caret) => caret.head !== null && inside(caret.head) && inside(caret.anchor));
    this.others.splice(0, this.others.length, ...kept);
  }

  /** The lines the carets are on: the cache keeps them, so a key typed at a
   *  caret far from the view never waits for its line. */
  lines(): Set<number> {
    const lines = new Set<number>();
    for (const caret of this.all()) if (caret.head) lines.add(caret.head.line);
    return lines;
  }

  /** Carets that met after a move or an edit become one: the text they
   *  share would otherwise be edited twice. */
  merge(): void {
    const first = spanOf(this.primary);
    if (!first) return;
    const kept = [{ caret: this.primary, span: first }];
    for (const caret of this.others) {
      const span = spanOf(caret);
      if (!span) continue;
      const into = kept.find((other) => overlaps(other.span, span));
      if (!into) kept.push({ caret, span });
      else into.span = absorb(into.caret, into.span, span);
    }
    this.others.splice(0, this.others.length, ...kept.slice(1).map((entry) => entry.caret));
  }
}

/** Stretches `caret` over `other` too, its head on the same side. */
function absorb(caret: Caret, span: Span, other: Span): Span {
  const start = comparePositions(other.start, span.start) < 0 ? other.start : span.start;
  const end = comparePositions(other.end, span.end) > 0 ? other.end : span.end;
  if (comparePositions(start, end) === 0) return span;
  const backward = caret.head !== null && caret.anchor !== null && comparePositions(caret.head, caret.anchor) < 0;
  caret.anchor = backward ? end : start;
  caret.head = backward ? start : end;
  return { start, end };
}

import { CopySpan, joinCopied, lineEnd, maxClipboardLength, partOfLine } from "../../protocol/clipboard";
import { CopyMeta } from "./clipboard-data";
import { LineCache } from "./LineCache";
import { comparePositions, startOf, TextRange } from "./TextPosition";

type CopyRefusal = "tooLarge" | "cutLine";

/** What a copy takes, for the host to read when the cache cannot. */
export interface CopySpans {
  readonly spans: CopySpan[];
  readonly wholeLines: boolean;
}

export type CopyPlan =
  | ({ readonly kind: "text"; readonly text: string; readonly meta: CopyMeta } & CopySpans)
  | ({ readonly kind: "host" } & CopySpans)
  | { readonly kind: "refused"; readonly why: CopyRefusal };

const isEmpty = (range: TextRange): boolean => comparePositions(startOf(range), { line: range.toLine, col: range.toCol }) === 0;
const wholeLine = (line: number): CopySpan => ({ fromLine: line, fromCol: 0, toLine: line, toCol: lineEnd });

/** What the carets copy, as in VS Code: when none selects anything, the
 *  line of each, once, with its line feed; otherwise each selection, and
 *  the line of a caret selecting nothing, joined by line feeds. `mark`
 *  ends a line cut at 64 KiB, whose text past the cut is not known. */
export function planCopy(selections: readonly TextRange[], lines: LineCache, mark: string): CopyPlan {
  const sorted = [...selections].sort((a, b) => comparePositions(startOf(a), startOf(b)));
  const wholeLines = sorted.every(isEmpty);
  const spans = wholeLines ? linesOf(sorted) : piecesOf(sorted);
  const parts = cachedParts(spans, lines, mark);
  if (parts === "missing") return { kind: "host", spans, wholeLines };
  if (!Array.isArray(parts)) return { kind: "refused", why: parts };
  const fromEmptySelection = wholeLines && selections.length === 1;
  const multicursorText = !wholeLines && parts.length > 1 ? parts : null;
  return { kind: "text", text: joinCopied(parts, wholeLines), meta: { fromEmptySelection, multicursorText }, spans, wholeLines };
}

function linesOf(sorted: readonly TextRange[]): CopySpan[] {
  const spans: CopySpan[] = [];
  for (const { fromLine } of sorted) {
    if (spans.length === 0 || spans[spans.length - 1].fromLine !== fromLine) spans.push(wholeLine(fromLine));
  }
  return spans;
}

/** A caret selecting nothing gives its line, unless the span before it
 *  starts on that line. */
function piecesOf(sorted: readonly TextRange[]): CopySpan[] {
  const spans: CopySpan[] = [];
  let previousLine = -1;
  for (const range of sorted) {
    if (!isEmpty(range)) spans.push({ ...range });
    else if (range.fromLine !== previousLine) spans.push(wholeLine(range.fromLine));
    previousLine = range.fromLine;
  }
  return spans;
}

/** The text of each span, read from the cache up to the first line it
 *  lacks: a span of the whole file stops there. */
function cachedParts(spans: readonly CopySpan[], lines: LineCache, mark: string): string[] | CopyRefusal | "missing" {
  const parts: string[] = [];
  let length = 0;
  for (const span of spans) {
    const pieces: string[] = [];
    for (let line = span.fromLine; line <= span.toLine; line++) {
      const text = lines.get(line);
      if (text === undefined) return "missing";
      const piece = partOfLine(span, line, text, mark);
      if (piece === null) return "cutLine";
      length += piece.length + 1;
      if (length > maxClipboardLength) return "tooLarge";
      pieces.push(piece);
    }
    parts.push(pieces.join("\n"));
  }
  return parts;
}

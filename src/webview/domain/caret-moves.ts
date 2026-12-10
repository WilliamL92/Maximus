import { LineCache } from "./LineCache";
import { TextPosition, TextRange } from "./TextPosition";

/** Past any line's end: clamping brings it back to the end of the line. */
export const lineEnd = 1e9;

/** Keeps a position in the file and, when its line is cached, in the line. */
export function clampPosition(pos: TextPosition, lines: LineCache): TextPosition {
  const line = Math.max(0, Math.min(lines.totalLines - 1, pos.line));
  const col = Math.max(0, pos.col);
  const length = lines.lengthOf(line);
  return { line, col: length === null ? col : Math.min(col, length) };
}

export function lineTarget(fromLine: number, delta: number, preferCol: number, lines: LineCache): TextPosition {
  const line = Math.max(0, Math.min(lines.totalLines - 1, fromLine + delta));
  const length = lines.lengthOf(line);
  return { line, col: length === null ? preferCol : Math.min(preferCol, length) };
}

/** `delta` characters from `pos`, wrapping to the next or previous line. */
export function charTarget(pos: TextPosition, delta: number, lines: LineCache): TextPosition {
  const col = pos.col + delta;
  if (col < 0) {
    if (pos.line <= 0) return { line: pos.line, col: 0 };
    return { line: pos.line - 1, col: lines.lengthOf(pos.line - 1) ?? 0 };
  }
  const length = lines.lengthOf(pos.line);
  if (length === null || col <= length) return { line: pos.line, col };
  if (pos.line < lines.totalLines - 1) return { line: pos.line + 1, col: 0 };
  return { line: pos.line, col: length };
}

/** Ctrl+L, as in VS Code: from the start of the span's first line to the
 *  start of the line after its last, line break included, or to the end
 *  of the file. Lines selected so already take one line more. */
export function expandLineSelection(span: TextRange, lines: LineCache): TextRange {
  const last = lines.totalLines - 1;
  if (span.toLine < last) return { fromLine: span.fromLine, fromCol: 0, toLine: span.toLine + 1, toCol: 0 };
  return { fromLine: span.fromLine, fromCol: 0, toLine: last, toCol: lines.lengthOf(last) ?? lineEnd };
}

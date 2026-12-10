/** A caret position; line and column are 0-based. */
export interface TextPosition {
  readonly line: number;
  readonly col: number;
}

/** A span of text, its start before its end. */
export interface TextRange {
  readonly fromLine: number;
  readonly fromCol: number;
  readonly toLine: number;
  readonly toCol: number;
}

export interface RangeEdit extends TextRange {
  readonly replacement: string;
}

/** Below zero when `a` comes first, zero when both are the same spot. */
export function comparePositions(a: TextPosition, b: TextPosition): number {
  return a.line !== b.line ? a.line - b.line : a.col - b.col;
}

export function startOf(range: TextRange): TextPosition {
  return { line: range.fromLine, col: range.fromCol };
}

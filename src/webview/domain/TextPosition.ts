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

/** The drawn rows of the file and the caret over them. */
export interface LinesView {
  /** Measures a row and a character once the file opens; returns the row height. */
  measure(): number;
  clear(): void;
  draw(start: number, end: number): void;
  place(offsetY: number): void;
  drawCaret(start: number, end: number): void;
}

/** The drawn rows of the file and the caret over them. */
export interface LinesView {
  /** Measures a row and a character once the file opens; returns the row height. */
  measure(): number;
  /** Widens the gutter when line numbers need more than its default room. */
  fitGutter(totalLines: number): void;
  /** Forgets what was drawn: the lines' content or numbering changed. */
  forgetDrawn(): void;
  clear(): void;
  draw(start: number, end: number): void;
  /** Puts the drawn rows at `offsetY`, cut at `rangeEnd`: rows past the end
   *  of the scroll range would lengthen it. */
  place(offsetY: number, rangeEnd: number): void;
  drawCaret(start: number, end: number): void;
}

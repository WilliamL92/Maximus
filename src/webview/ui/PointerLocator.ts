import { EditorState } from "../application/EditorState";
import { TextPosition } from "../domain/TextPosition";
import { TextGrid } from "./TextGrid";

export interface PointerPoint {
  readonly clientX: number;
  readonly clientY: number;
}

/** Maps a pointer to a text position. The line comes from the drawn row
 *  under it, its data-line, not from `y / lineHeight`, which drifts over
 *  thousands of lines; the column from the measured character width and the
 *  tab stops, counted from the rows' left edge, which moves when the view
 *  scrolls sideways. */
export class PointerLocator {
  constructor(
    private readonly rendered: HTMLElement,
    private readonly state: EditorState,
    private readonly grid: TextGrid,
  ) {}

  /** Null when no row is drawn. Past the drawn rows (a drag beyond an
   *  edge) the line is counted on from the first or the last row. */
  position(point: PointerPoint): TextPosition | null {
    const { lines, geometry } = this.state;
    if (!lines.totalLines || !geometry.lineHeight) return null;
    const rect = this.rendered.getBoundingClientRect();
    let line = this.rowLineAt(point.clientY, rect);
    if (line < 0) {
      const beyond = this.lineBeyondRows(point.clientY, rect);
      if (beyond === null) return null;
      line = beyond;
    }
    line = Math.max(0, Math.min(lines.totalLines - 1, line));
    const cell = (point.clientX - rect.left - this.grid.contentLeft()) / this.grid.charWidth;
    const col = this.state.tabs.colAt(lines.get(line), cell);
    const length = lines.lengthOf(line);
    return { line, col: length === null ? col : Math.min(col, length) };
  }

  private rowLineAt(clientY: number, rect: DOMRect): number {
    if (clientY < rect.top || clientY >= rect.bottom) return -1;
    const index = Math.floor((clientY - rect.top) / this.state.geometry.lineHeight);
    const rows = this.rendered.querySelectorAll<HTMLElement>(".row");
    if (index < 0 || index >= rows.length) return -1;
    const line = lineOf(rows[index]);
    return Number.isNaN(line) ? -1 : line;
  }

  private lineBeyondRows(clientY: number, rect: DOMRect): number | null {
    const rows = this.rendered.querySelectorAll<HTMLElement>(".row");
    if (rows.length === 0) return null;
    const firstLine = lineOf(rows[0]);
    const lastLine = lineOf(rows[rows.length - 1]);
    if (Number.isNaN(firstLine) || Number.isNaN(lastLine)) return null;
    const lineHeight = this.state.geometry.lineHeight;
    if (clientY < rect.top) return Math.max(0, firstLine - Math.ceil((rect.top - clientY) / lineHeight));
    return Math.min(this.state.lines.totalLines - 1, lastLine + Math.ceil((clientY - rect.bottom) / lineHeight));
  }
}

function lineOf(row: HTMLElement): number {
  return parseInt(row.dataset.line ?? "", 10);
}

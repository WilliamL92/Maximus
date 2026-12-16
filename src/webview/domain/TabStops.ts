const tab = 9;

/** Where a line's characters stand on screen, in cells of the monospace
 *  grid: a tab reaches the next multiple of `size`, as the rows draw it
 *  (CSS `tab-size`); any other character takes one cell. */
export class TabStops {
  size = 4;

  /** The cell where column `col` starts; past the line's end, or when the
   *  line is not known, one cell a column. */
  cellOf(text: string | undefined, col: number): number {
    const first = text === undefined || this.size === 1 ? -1 : text.indexOf("\t");
    if (text === undefined || first === -1 || first >= col) return col;
    const end = Math.min(col, text.length);
    let cell = first;
    for (let i = first; i < end; i++) cell = this.next(text, i, cell);
    return cell + col - end;
  }

  /** The column whose left edge is nearest to `cell`, a fractional cell. */
  colAt(text: string | undefined, cell: number): number {
    if (text === undefined || this.size === 1 || text.indexOf("\t") === -1) return Math.max(0, Math.round(cell));
    let at = 0;
    for (let i = 0; i < text.length; i++) {
      const next = this.next(text, i, at);
      if (cell < (at + next) / 2) return i;
      at = next;
    }
    return text.length + Math.max(0, Math.round(cell - at));
  }

  private next(text: string, i: number, cell: number): number {
    return text.charCodeAt(i) === tab ? cell + this.size - (cell % this.size) : cell + 1;
  }
}

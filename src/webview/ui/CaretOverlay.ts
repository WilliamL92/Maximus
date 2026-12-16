import { EditorState } from "../application/EditorState";
import { TextGrid } from "./TextGrid";

/** A bar per caret and a rectangle per line each selection covers, drawn
 *  over the rows inside #rendered so they move with its transform. */
export class CaretOverlay {
  /** Rows by line: their offsetTop is rounded by the browser, where
   *  `line * lineHeight` drifts with a fractional height. */
  private readonly rows = new Map<number, HTMLElement>();
  private selection: DocumentFragment | null = null;
  private left = 0;
  private start = 0;

  constructor(
    private readonly rendered: HTMLElement,
    private readonly state: EditorState,
    private readonly grid: TextGrid,
  ) {}

  draw(start: number, end: number): void {
    for (const element of this.rendered.querySelectorAll(".caret, .sel-line")) element.remove();
    const { carets, lines } = this.state;
    if (!carets.primary.head) return;
    this.left = this.grid.contentLeft();
    this.start = start;
    this.indexRows();
    const drawn = document.createDocumentFragment();
    this.selection = drawn;
    for (const caret of carets.all()) if (caret.anchor) caret.forEachSelectedSpan(start, end, lines, this.drawSpan);
    this.selection = null;
    for (const { head } of carets.all()) {
      if (!head || head.line < start || head.line >= end) continue;
      const bar = document.createElement("div");
      bar.className = "caret";
      bar.style.left = `${this.xOf(head.line, head.col)}px`;
      bar.style.top = `${this.topOf(head.line)}px`;
      bar.style.height = `${this.heightOf(head.line)}px`;
      drawn.appendChild(bar);
    }
    this.rendered.appendChild(drawn);
  }

  private readonly drawSpan = (line: number, fromCol: number, toCol: number): void => {
    const span = document.createElement("div");
    span.className = "sel-line";
    const left = this.xOf(line, fromCol);
    span.style.left = `${left}px`;
    // A collapsed span still shows: a line break or an empty line.
    span.style.width = `${Math.max(2, this.xOf(line, toCol) - left)}px`;
    span.style.top = `${this.topOf(line)}px`;
    span.style.height = `${this.heightOf(line)}px`;
    this.selection?.appendChild(span);
  };

  private xOf(line: number, col: number): number {
    const { tabs, lines } = this.state;
    return this.left + tabs.cellOf(lines.get(line), col) * this.grid.charWidth;
  }

  private indexRows(): void {
    this.rows.clear();
    for (const row of this.rendered.querySelectorAll<HTMLElement>(".row")) {
      this.rows.set(parseInt(row.dataset.line ?? "", 10), row);
    }
  }

  private topOf(line: number): number {
    const row = this.rows.get(line);
    return row ? row.offsetTop : (line - this.start) * this.state.geometry.lineHeight;
  }

  private heightOf(line: number): number {
    const row = this.rows.get(line);
    return row ? row.offsetHeight : this.state.geometry.lineHeight;
  }
}

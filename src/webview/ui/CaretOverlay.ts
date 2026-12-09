import { EditorState } from "../application/EditorState";
import { TextGrid } from "./TextGrid";

/** The caret bar and one rectangle per selected line, drawn over the rows
 *  inside #rendered so they move with its transform. */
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
    const { caret, lines } = this.state;
    const head = caret.head;
    if (!head) return;
    this.left = this.grid.contentLeft();
    this.start = start;
    this.indexRows();
    if (caret.anchor) {
      this.selection = document.createDocumentFragment();
      caret.forEachSelectedSpan(start, end, lines, this.drawSpan);
      this.rendered.appendChild(this.selection);
      this.selection = null;
    }
    if (head.line < start || head.line >= end) return;
    const bar = document.createElement("div");
    bar.className = "caret";
    bar.style.left = `${this.left + head.col * this.grid.charWidth}px`;
    bar.style.top = `${this.topOf(head.line)}px`;
    bar.style.height = `${this.heightOf(head.line)}px`;
    this.rendered.appendChild(bar);
  }

  private readonly drawSpan = (line: number, fromCol: number, toCol: number): void => {
    const span = document.createElement("div");
    span.className = "sel-line";
    span.style.left = `${this.left + fromCol * this.grid.charWidth}px`;
    // A collapsed span still shows: a line break or an empty line.
    span.style.width = `${Math.max(2, (toCol - fromCol) * this.grid.charWidth)}px`;
    span.style.top = `${this.topOf(line)}px`;
    span.style.height = `${this.heightOf(line)}px`;
    this.selection?.appendChild(span);
  };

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

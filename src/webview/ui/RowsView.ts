import { EditorState } from "../application/EditorState";
import { LineHighlighter } from "../application/LineHighlighter";
import { LinesView } from "../application/ports/LinesView";
import { CaretOverlay } from "./CaretOverlay";
import { markHits, setLineHtml } from "./line-content";
import { TextGrid } from "./TextGrid";

/** The rows of the drawn window, rebuilt each frame: a few dozen at most. */
export class RowsView implements LinesView {
  private readonly overlay: CaretOverlay;

  constructor(
    private readonly rendered: HTMLElement,
    private readonly state: EditorState,
    private readonly highlighter: LineHighlighter,
    private readonly grid: TextGrid,
  ) {
    this.overlay = new CaretOverlay(rendered, state, grid);
  }

  measure(): number {
    return this.grid.measure();
  }

  clear(): void {
    this.rendered.replaceChildren();
  }

  draw(start: number, end: number): void {
    const fragment = document.createDocumentFragment();
    for (let line = start; line < end; line++) fragment.appendChild(this.row(line));
    this.rendered.replaceChildren(fragment);
  }

  place(offsetY: number): void {
    this.rendered.style.transform = `translateY(${offsetY}px)`;
  }

  drawCaret(start: number, end: number): void {
    this.overlay.draw(start, end);
  }

  private row(line: number): HTMLElement {
    const row = document.createElement("div");
    row.className = "row";
    row.dataset.line = String(line);
    const gutter = document.createElement("span");
    gutter.className = "gutter";
    gutter.textContent = (line + 1).toString();
    const content = document.createElement("span");
    content.className = "content";
    const text = this.state.lines.get(line);
    if (text === undefined) content.textContent = "…";
    else this.fill(content, line, text);
    row.appendChild(gutter);
    row.appendChild(content);
    return row;
  }

  private fill(content: HTMLElement, line: number, text: string): void {
    setLineHtml(content, this.highlighter.toHtml(text));
    const { search } = this.state;
    const hits = search.hits.on(line);
    if (hits && hits.length > 0) markHits(content, text, hits, search);
  }
}

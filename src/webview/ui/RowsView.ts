import { EditorState } from "../application/EditorState";
import { LineHighlighter } from "../application/LineHighlighter";
import { LinesView } from "../application/ports/LinesView";
import { CaretOverlay } from "./CaretOverlay";
import { markHits, setLineHtml } from "./line-content";
import { TextGrid } from "./TextGrid";

const keepLines = 2000;
const cacheMaxChars = 8 * 1024 * 1024;

/** The rows of the drawn window, rebuilt each frame: a few dozen at most. */
export class RowsView implements LinesView {
  private readonly overlay: CaretOverlay;
  /** Colored lines recently drawn. Every scroll, caret move and key
   *  rebuilds the rows: without it each one colors again lines that did
   *  not change. An entry serves only while its text still matches. */
  private readonly colored = new Map<number, { text: string; html: string }>();
  private coloredChars = 0;
  /** The widest the rows have been, once wider than the view. */
  private widest = 0;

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

  fitGutter(totalLines: number): void {
    this.grid.fitGutter(totalLines);
  }

  forgetDrawn(): void {
    this.forgetColors();
    this.widest = 0;
    this.rendered.style.minWidth = "";
  }

  clear(): void {
    this.rendered.replaceChildren();
  }

  draw(start: number, end: number): void {
    const fragment = document.createDocumentFragment();
    for (let line = start; line < end; line++) fragment.appendChild(this.row(line));
    this.rendered.replaceChildren(fragment);
    this.holdWidth();
    this.prune(start, end);
  }

  place(offsetY: number, rangeEnd: number): void {
    this.rendered.style.transform = `translateY(${offsetY}px)`;
    this.rendered.style.maxHeight = `${Math.max(0, rangeEnd - offsetY)}px`;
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
    setLineHtml(content, this.html(line, text));
    const { search } = this.state;
    const hits = search.hits.on(line);
    if (hits && hits.length > 0) markHits(content, text, hits, search);
  }

  private html(line: number, text: string): string {
    const known = this.colored.get(line);
    if (known !== undefined && known.text === text) return known.html;
    const html = this.highlighter.toHtml(text);
    if (this.coloredChars > cacheMaxChars) this.forgetColors();
    this.colored.set(line, { text, html });
    this.coloredChars += html.length;
    return html;
  }

  private forgetColors(): void {
    this.colored.clear();
    this.coloredChars = 0;
  }

  /** Lines still loading draw as "…": the rows would narrow, the bottom
   *  scrollbar go and come back, and the right one change length under a
   *  dragged thumb, which then jumps. They keep the widest width they had. */
  private holdWidth(): void {
    const width = this.rendered.getBoundingClientRect().width;
    const view = this.rendered.parentElement?.clientWidth ?? 0;
    if (width <= view || width <= this.widest) return;
    this.widest = width;
    this.rendered.style.minWidth = `max(100%, ${width}px)`;
  }

  /** Keeps the colored lines around the window only. */
  private prune(start: number, end: number): void {
    if (this.colored.size <= keepLines) return;
    const low = Math.max(0, start - keepLines / 2);
    const high = end + keepLines / 2;
    for (const line of this.colored.keys()) if (line < low || line > high) this.colored.delete(line);
  }
}

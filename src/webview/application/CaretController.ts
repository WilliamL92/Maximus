import { charTarget, clampPosition, lineTarget } from "../domain/caret-moves";
import { TextPosition } from "../domain/TextPosition";
import { wordAround } from "../domain/word-bounds";
import { EditorContext } from "./EditorContext";
import { Renderer } from "./Renderer";
import { ScrollController } from "./ScrollController";

const origin: TextPosition = { line: 0, col: 0 };
/** Past any line's end: clamping brings it back to the end of the line. */
const lineEnd = 1e9;

export class CaretController {
  constructor(
    private readonly context: EditorContext,
    private readonly renderer: Renderer,
    private readonly scroll: ScrollController,
  ) {}

  /** Puts the caret at `pos`; `extend` grows the selection from its anchor. */
  place(pos: TextPosition, extend: boolean): void {
    this.set(pos, extend, false, false);
  }

  /** Puts the caret at `pos` and scrolls to it. */
  placeAndReveal(pos: TextPosition): void {
    this.set(pos, false, false, true);
  }

  /** Keeps the caret and the selection inside a file that got shorter. */
  clampToFile(): void {
    const { caret, lines } = this.context.state;
    if (lines.totalLines === 0) {
      caret.head = null;
      caret.anchor = null;
      return;
    }
    if (caret.head && caret.head.line >= lines.totalLines) caret.head = { line: lines.totalLines - 1, col: 0 };
    if (caret.anchor && caret.anchor.line >= lines.totalLines) caret.anchor = null;
  }

  moveLines(delta: number, extend: boolean): void {
    const { caret, lines } = this.context.state;
    this.set(lineTarget(this.head.line, delta, caret.preferCol, lines), extend, true, true);
  }

  moveChars(delta: number, extend: boolean): void {
    this.set(charTarget(this.head, delta, this.context.state.lines), extend, false, true);
  }

  home(toFileStart: boolean, extend: boolean): void {
    this.set(toFileStart ? origin : { line: this.head.line, col: 0 }, extend, false, true);
  }

  end(toFileEnd: boolean, extend: boolean): void {
    const { lines } = this.context.state;
    const line = toFileEnd ? lines.totalLines - 1 : this.head.line;
    this.set({ line, col: lines.lengthOf(line) ?? lineEnd }, extend, false, true);
  }

  /** Grows the selection by a line as a drag scrolls past an edge, at the
   *  column the drag aims for. */
  extendLine(delta: number): void {
    const { caret, lines } = this.context.state;
    this.set(lineTarget(caret.head ? caret.head.line : 0, delta, caret.preferCol, lines), true, true, false);
  }

  selectAll(): boolean {
    const { state, viewport } = this.context;
    if (!state.indexReady || state.lines.totalLines === 0) return false;
    const last = state.lines.totalLines - 1;
    state.caret.anchor = origin;
    this.place({ line: last, col: state.lines.lengthOf(last) ?? lineEnd }, true);
    viewport.clearNativeSelection();
    return true;
  }

  /** Selects the word under `pos`; false when it touches none. */
  selectWord(pos: TextPosition): boolean {
    const { caret, lines } = this.context.state;
    const text = lines.get(pos.line);
    if (text === undefined) return false;
    const { start, end } = wordAround(text, pos.col);
    if (start === end) return false;
    caret.anchor = { line: pos.line, col: start };
    this.place({ line: pos.line, col: end }, true);
    return true;
  }

  private get head(): TextPosition {
    return this.context.state.caret.head ?? origin;
  }

  private set(pos: TextPosition, extend: boolean, keepPreferCol: boolean, reveal: boolean): void {
    const { lines, caret } = this.context.state;
    if (lines.totalLines === 0) return;
    caret.moveHead(clampPosition(pos, lines), extend, keepPreferCol);
    // A click lands on screen already: only keyboard moves scroll to the caret.
    if (reveal) this.reveal();
    this.renderer.schedule();
  }

  private reveal(): void {
    const { state, viewport, bufferLines } = this.context;
    const { geometry } = state;
    const line = this.head.line;
    const visibleCount = Math.max(1, Math.floor(viewport.clientHeight() / geometry.lineHeight));
    // visibleStart counts the buffer rows drawn above the viewport.
    const firstVisible = state.visibleStart + bufferLines;
    let target: number | null = null;
    if (line < firstVisible) target = line * geometry.lineHeight;
    else if (line > firstVisible + visibleCount - 1) target = (line - visibleCount + 1) * geometry.lineHeight;
    if (target === null) return;
    state.anchors.anchorLine = -1;
    this.scroll.scrollProgrammatically(Math.max(0, geometry.realTop(target, viewport.clientHeight())));
  }
}

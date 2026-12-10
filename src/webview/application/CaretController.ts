import { Caret } from "../domain/Caret";
import { charTarget, clampPosition, lineTarget } from "../domain/caret-moves";
import { TextPosition } from "../domain/TextPosition";
import { wordAround } from "../domain/word-bounds";
import { EditorContext } from "./EditorContext";
import { Renderer } from "./Renderer";
import { ScrollController } from "./ScrollController";

const origin: TextPosition = { line: 0, col: 0 };
/** Past any line's end: clamping brings it back to the end of the line. */
const lineEnd = 1e9;

const headOf = (caret: Caret): TextPosition => caret.head ?? origin;

/** Places and moves the carets. A click, a jump or a selection made anew
 *  leaves one caret; keys move every caret, as in VS Code, and the view
 *  follows the primary one. */
export class CaretController {
  constructor(
    private readonly context: EditorContext,
    private readonly renderer: Renderer,
    private readonly scroll: ScrollController,
  ) {}

  /** Puts the caret at `pos`, alone; `extend` grows the selection from its anchor. */
  place(pos: TextPosition, extend: boolean): void {
    this.context.state.carets.collapse();
    this.set(pos, extend, false, false);
  }

  /** Puts the caret at `pos`, alone, and scrolls to it. */
  placeAndReveal(pos: TextPosition): void {
    this.context.state.carets.collapse();
    this.set(pos, false, false, true);
  }

  /** Back to the primary caret alone, in view; false when it already was. */
  collapse(): boolean {
    if (!this.context.state.carets.collapse()) return false;
    this.reveal();
    this.renderer.schedule();
    return true;
  }

  /** Keeps the carets and their selections inside a file that got shorter. */
  clampToFile(): void {
    const { caret, carets, lines } = this.context.state;
    carets.keepWithin(lines.totalLines);
    if (lines.totalLines === 0) {
      caret.head = null;
      caret.anchor = null;
      return;
    }
    if (caret.head && caret.head.line >= lines.totalLines) caret.head = { line: lines.totalLines - 1, col: 0 };
    if (caret.anchor && caret.anchor.line >= lines.totalLines) caret.anchor = null;
  }

  moveLines(delta: number, extend: boolean): void {
    const { lines } = this.context.state;
    this.moveAll((caret) => lineTarget(headOf(caret).line, delta, caret.preferCol, lines), extend, true);
  }

  moveChars(delta: number, extend: boolean): void {
    const { lines } = this.context.state;
    this.moveAll((caret) => charTarget(headOf(caret), delta, lines), extend, false);
  }

  /** Ctrl+Home brings every caret to one spot: one caret is left. */
  home(toFileStart: boolean, extend: boolean): void {
    if (toFileStart) this.context.state.carets.collapse();
    this.moveAll((caret) => (toFileStart ? origin : { line: headOf(caret).line, col: 0 }), extend, false);
  }

  end(toFileEnd: boolean, extend: boolean): void {
    const { lines, carets } = this.context.state;
    if (toFileEnd) carets.collapse();
    const lineOf = (caret: Caret): number => (toFileEnd ? lines.totalLines - 1 : headOf(caret).line);
    this.moveAll((caret) => ({ line: lineOf(caret), col: lines.lengthOf(lineOf(caret)) ?? lineEnd }), extend, false);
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
    state.carets.collapse();
    state.caret.anchor = origin;
    this.place({ line: last, col: state.lines.lengthOf(last) ?? lineEnd }, true);
    viewport.clearNativeSelection();
    return true;
  }

  /** Selects the word under `pos`, alone; false when it touches none. */
  selectWord(pos: TextPosition): boolean {
    const { caret, lines } = this.context.state;
    const text = lines.get(pos.line);
    if (text === undefined) return false;
    const { start, end } = wordAround(text, pos.col);
    if (start === end) return false;
    this.context.state.carets.collapse();
    caret.anchor = { line: pos.line, col: start };
    this.place({ line: pos.line, col: end }, true);
    return true;
  }

  private moveAll(target: (caret: Caret) => TextPosition, extend: boolean, keepPreferCol: boolean): void {
    const { carets, lines } = this.context.state;
    if (lines.totalLines === 0) return;
    for (const caret of carets.others) caret.moveHead(clampPosition(target(caret), lines), extend, keepPreferCol);
    this.set(target(carets.primary), extend, keepPreferCol, true);
    carets.merge();
  }

  private set(pos: TextPosition, extend: boolean, keepPreferCol: boolean, reveal: boolean): void {
    const { lines, caret, carets } = this.context.state;
    if (lines.totalLines === 0) return;
    // The next Ctrl+D follows the search bar's toggles again.
    carets.wordSearch = false;
    caret.moveHead(clampPosition(pos, lines), extend, keepPreferCol);
    // A click lands on screen already: only keyboard moves scroll to the caret.
    if (reveal) this.reveal();
    this.renderer.schedule();
  }

  private reveal(): void {
    const { state, viewport, bufferLines } = this.context;
    const { geometry } = state;
    const line = headOf(state.caret).line;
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

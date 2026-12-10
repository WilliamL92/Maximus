import { TextPosition } from "../domain/TextPosition";
import { CaretController } from "./CaretController";
import { EditorContext } from "./EditorContext";
import { ScrollController } from "./ScrollController";

const autoScrollMs = 50;

/** Mouse selection: a press places the caret, a drag extends the selection. */
export class DragController {
  private dragging = false;
  private pointerId = -1;
  private timer = 0;
  private direction = 0;

  constructor(
    private readonly context: EditorContext,
    private readonly caret: CaretController,
    private readonly scroll: ScrollController,
  ) {}

  /** Only the primary button alone places the caret, and not during a Replace All. */
  accepts(button: number, buttons: number, pointerType: string): boolean {
    if (this.context.state.replaceLocked || button !== 0) return false;
    return pointerType !== "mouse" || buttons === 1;
  }

  press(pos: TextPosition, extend: boolean, pointerId: number): void {
    this.caret.place(pos, extend);
    if (extend) return;
    this.dragging = true;
    this.pointerId = pointerId;
  }

  follows(pointerId: number): boolean {
    return this.dragging && (this.pointerId === -1 || pointerId === this.pointerId);
  }

  /** The pointer is over the text: the selection follows it. */
  hover(pos: TextPosition | null): void {
    this.stopAutoScroll();
    if (pos) this.caret.place(pos, true);
  }

  /** Past an edge the view scrolls one line every 50 ms: predictable, unlike
   *  the browser's own burst-scroll. */
  autoScroll(direction: number): void {
    if (this.timer && this.direction === direction) return;
    this.stopAutoScroll();
    this.direction = direction;
    this.timer = this.context.scheduler.every(autoScrollMs, () => this.step());
  }

  /** Double-click: selects the word under the pointer, and ends the drag its
   *  second press began, so the pointer moving on keeps the word; false when
   *  no word is there. */
  selectWord(pos: TextPosition | null): boolean {
    if (this.context.state.replaceLocked || !pos || !this.caret.selectWord(pos)) return false;
    this.release(null);
    return true;
  }

  /** Ends the drag of `pointerId` (null: any); false when none was running. */
  release(pointerId: number | null): boolean {
    if (!this.dragging) return false;
    if (pointerId !== null && this.pointerId !== -1 && pointerId !== this.pointerId) return false;
    this.dragging = false;
    this.pointerId = -1;
    this.stopAutoScroll();
    return true;
  }

  private step(): void {
    if (!this.dragging) {
      this.stopAutoScroll();
      return;
    }
    const { state, viewport } = this.context;
    state.anchors.anchorLine = -1;
    this.scroll.scrollProgrammatically(Math.max(0, viewport.scrollTop() + this.direction * state.geometry.lineHeight));
    this.caret.extendLine(this.direction);
  }

  private stopAutoScroll(): void {
    if (!this.timer) return;
    this.context.scheduler.stopEvery(this.timer);
    this.timer = 0;
    this.direction = 0;
  }
}

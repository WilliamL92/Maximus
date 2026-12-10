import { EditorContext } from "./EditorContext";
import { Renderer } from "./Renderer";

const quietMs = 80;
const arrowStepPx = 60;

/** Scroll events, jumps and the scrollbar arrow snap. */
export class ScrollController {
  private lastScrollTop = 0;
  private lastWheelAt = 0;
  private lastKeyAt = 0;
  private lastSnapAt = 0;

  constructor(
    private readonly context: EditorContext,
    private readonly renderer: Renderer,
  ) {}

  /** A small scroll that no wheel or key caused is a click on a scrollbar
   *  arrow: it moves one virtual line, where ~40 raw pixels would move
   *  hundreds in a compressed scrollbar. At the top or the bottom the first
   *  or the last line shows instead: a dragged thumb reaches them a few
   *  pixels after its last move. Any other scroll frees the line an arrow
   *  pinned, or the view would stay on it under a dragged thumb. */
  onScroll(): void {
    const { viewport, scheduler, state } = this.context;
    const now = scheduler.now();
    // Our own re-positioning fires a scroll event, at times before the timer
    // that ends programmaticScroll: ignore scrolls for a while after a snap.
    if (state.anchors.programmaticScroll || now - this.lastSnapAt < quietMs) {
      this.lastScrollTop = viewport.scrollTop();
      this.renderer.render();
      return;
    }
    const delta = viewport.scrollTop() - this.lastScrollTop;
    const userless = now - this.lastWheelAt > quietMs && now - this.lastKeyAt > quietMs;
    if (delta !== 0 && Math.abs(delta) < arrowStepPx && userless && !this.atAnEnd()) {
      this.stepOneLine(delta > 0 ? 1 : -1, now);
      return;
    }
    this.lastScrollTop = viewport.scrollTop();
    state.anchors.anchorLine = -1;
    state.anchors.topAnchorLine = -1;
    this.renderer.render();
  }

  onWheel(): void {
    this.lastWheelAt = this.context.scheduler.now();
    this.context.state.anchors.topAnchorLine = -1;
  }

  /** A key moves the caret: the scroll it causes is no arrow click. */
  noteKeyScroll(): void {
    this.lastKeyAt = this.context.scheduler.now();
    this.context.state.anchors.topAnchorLine = -1;
  }

  onResize(): void {
    this.resizeSpacer();
    this.renderer.render();
  }

  resizeSpacer(): void {
    const { state, viewport } = this.context;
    viewport.setSpacerHeight(state.geometry.resize(state.lines.totalLines));
  }

  /** Centers `line` through the anchor, exact where scrollTop is not. */
  jumpToLine(line: number): void {
    const { state, viewport } = this.context;
    const { anchors, geometry } = state;
    anchors.anchorLine = line;
    anchors.topAnchorLine = -1;
    const virtualTop = Math.max(0, line * geometry.lineHeight - viewport.clientHeight() / 2);
    anchors.programmaticScroll = true;
    viewport.setScrollTop(Math.max(0, geometry.realTop(virtualTop, viewport.clientHeight())));
    // No scroll event fires when the position does not change.
    this.renderer.render();
    this.endProgrammaticScroll();
  }

  /** Scrolls the least that shows `line`, as when a key moves the caret. */
  revealLine(line: number): void {
    const { state, viewport } = this.context;
    const { geometry, firstVisible } = state;
    const visibleCount = Math.max(1, Math.floor(viewport.clientHeight() / geometry.lineHeight));
    let target: number | null = null;
    if (line < firstVisible) target = line * geometry.lineHeight;
    else if (line > firstVisible + visibleCount - 1) target = (line - visibleCount + 1) * geometry.lineHeight;
    if (target === null) return;
    state.anchors.anchorLine = -1;
    this.scrollProgrammatically(Math.max(0, geometry.realTop(target, viewport.clientHeight())));
  }

  /** Writes scrollTop for the program: the scroll event it fires keeps the anchors. */
  scrollProgrammatically(px: number): void {
    this.context.state.anchors.programmaticScroll = true;
    this.context.viewport.setScrollTop(px);
    this.endProgrammaticScroll();
  }

  /** On the next tick, once the scroll event of the write is handled. */
  private endProgrammaticScroll(): void {
    const anchors = this.context.state.anchors;
    this.context.scheduler.after(0, () => {
      anchors.programmaticScroll = false;
    });
  }

  private atAnEnd(): boolean {
    const { viewport, state } = this.context;
    const top = viewport.scrollTop();
    return top <= 0 || top >= viewport.scrollHeight() - viewport.clientHeight() - state.geometry.endSnapPx();
  }

  private stepOneLine(direction: number, now: number): void {
    const { state, viewport } = this.context;
    const { anchors, geometry, lines } = state;
    const visibleCount = Math.max(1, Math.floor(viewport.clientHeight() / geometry.lineHeight));
    const maxFirstVisible = Math.max(0, lines.totalLines - visibleCount);
    const topLine = anchors.topAnchorLine >= 0 ? anchors.topAnchorLine : state.firstVisible;
    // Pinning the top line bypasses scrollTop, which cannot express one line
    // when the scrollbar is compressed.
    anchors.topAnchorLine = Math.max(0, Math.min(maxFirstVisible, topLine + direction));
    this.lastSnapAt = now;
    viewport.setScrollTop(geometry.realTop(anchors.topAnchorLine * geometry.lineHeight, viewport.clientHeight()));
    this.lastScrollTop = viewport.scrollTop();
    this.renderer.render();
  }
}

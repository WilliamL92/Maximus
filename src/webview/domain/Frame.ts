import { ScrollGeometry } from "./ScrollGeometry";
import { ViewAnchors } from "./ViewAnchors";

/** The viewport as a frame reads it, sampled once before anything is drawn. */
export interface ViewSample {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/** The window of lines a frame draws and where it sits. One instance serves
 *  every frame: render runs on each scroll event. */
export class Frame {
  start = 0;
  end = 0;
  /** The line at the top of the viewport: `start` is up to `bufferLines`
   *  above it, fewer at the start of the file. */
  firstVisible = 0;
  private visibleCount = 0;
  private anchored = false;
  private atEnd = false;

  constructor(
    private readonly geometry: ScrollGeometry,
    private readonly bufferLines: number,
  ) {}

  layout(view: ViewSample, anchors: ViewAnchors, totalLines: number): void {
    const lineHeight = this.geometry.lineHeight;
    this.visibleCount = Math.ceil(view.clientHeight / lineHeight);
    const maxFirstVisible = Math.max(0, totalLines - this.visibleCount);
    this.anchored = false;
    this.atEnd = false;
    if (anchors.topAnchorLine >= 0 && anchors.topAnchorLine < totalLines) {
      this.firstVisible = Math.min(anchors.topAnchorLine, maxFirstVisible);
      if (this.firstVisible >= maxFirstVisible) this.atEnd = true;
      else this.anchored = true;
    } else if (anchors.anchorLine >= 0 && anchors.anchorLine < totalLines) {
      this.center(anchors.anchorLine, maxFirstVisible);
    } else {
      this.firstVisible = Math.floor(this.geometry.virtualTop(view.scrollTop, view.clientHeight) / lineHeight);
    }
    if (!this.anchored && (this.firstVisible >= maxFirstVisible || this.isScrollBottom(view))) {
      this.firstVisible = maxFirstVisible;
      // A file shorter than the viewport keeps its first line at the top.
      if (totalLines > this.visibleCount) this.atEnd = true;
    }
    this.start = Math.max(0, this.firstVisible - this.bufferLines);
    this.end = Math.min(totalLines, this.firstVisible + this.visibleCount + this.bufferLines);
  }

  /** The translateY that puts the drawn window in place. `readScrollTop`
   *  reads scrollTop again, after the rows were replaced. */
  offset(view: ViewSample, anchors: ViewAnchors, totalLines: number, readScrollTop: () => number): number {
    const lineHeight = this.geometry.lineHeight;
    if (anchors.topAnchorLine >= 0 && !this.atEnd) {
      return view.scrollTop - (this.firstVisible - this.start) * lineHeight;
    }
    if (this.anchored) return this.centeredOffset(view, anchors.anchorLine);
    if (this.atEnd) {
      const lastLineTop = view.clientHeight - lineHeight;
      return view.scrollTop + lastLineTop - (totalLines - 1 - this.start) * lineHeight;
    }
    // Compressed, scrollTop carries several lines of float drift: snap the
    // first visible line to the top rather than align it to the pixel. Near
    // the start of the file fewer than `bufferLines` rows are drawn above it.
    if (this.geometry.scale < 1) return view.scrollTop - (this.firstVisible - this.start) * lineHeight;
    return this.start * lineHeight - readScrollTop() + view.scrollTop;
  }

  private center(anchorLine: number, maxFirstVisible: number): void {
    const half = Math.floor(this.visibleCount / 2);
    this.anchored = true;
    this.firstVisible = Math.max(0, Math.min(maxFirstVisible, anchorLine - half));
    if (this.firstVisible >= maxFirstVisible && anchorLine > maxFirstVisible + half) {
      this.anchored = false;
      this.atEnd = true;
    }
  }

  private centeredOffset(view: ViewSample, anchorLine: number): number {
    const lineHeight = this.geometry.lineHeight;
    if (this.start === 0 && anchorLine < Math.floor(this.visibleCount / 2)) return view.scrollTop;
    const anchorTop = Math.floor(view.clientHeight / 2) - Math.floor(lineHeight / 2);
    return view.scrollTop + anchorTop - (anchorLine - this.start) * lineHeight;
  }

  private isScrollBottom(view: ViewSample): boolean {
    const maxScroll = Math.max(0, view.scrollHeight - view.clientHeight);
    return maxScroll > 0 && view.scrollTop >= maxScroll - this.geometry.endSnapPx();
  }
}

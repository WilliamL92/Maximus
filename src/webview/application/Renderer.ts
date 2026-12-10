import { Frame, ViewSample } from "../domain/Frame";
import { EditorContext } from "./EditorContext";
import { HitLoader } from "./HitLoader";
import { LineLoader } from "./LineLoader";
import { LinesView } from "./ports/LinesView";

/** Draws the window of lines around the scroll position: only the visible
 *  rows and a buffer around them are ever in the DOM. */
export class Renderer {
  private frameRequest = 0;
  private readonly frame: Frame;
  private readonly sample: ViewSample = { scrollTop: 0, clientHeight: 0, scrollHeight: 0 };
  private readonly readScrollTop = (): number => this.context.viewport.scrollTop();

  constructor(
    private readonly context: EditorContext,
    private readonly view: LinesView,
    private readonly lineLoader: LineLoader,
    private readonly hitLoader: HitLoader,
  ) {
    this.frame = new Frame(context.state.geometry, context.bufferLines);
  }

  /** Renders on the next frame, once however many updates arrive before it. */
  schedule(): void {
    if (this.frameRequest) return;
    this.frameRequest = this.context.scheduler.nextFrame(() => {
      this.frameRequest = 0;
      this.render();
    });
  }

  render(): void {
    const { state } = this.context;
    const { lines, anchors } = state;
    if (!lines.totalLines) {
      this.view.clear();
      return;
    }
    this.sampleViewport();
    const frame = this.frame;
    frame.layout(this.sample, anchors, lines.totalLines);
    state.visibleStart = frame.start;
    state.visibleEnd = frame.end;
    state.firstVisible = frame.firstVisible;
    this.hitLoader.request(false);
    lines.forEachMissingRun(frame.start, frame.end, this.lineLoader.request);
    this.view.draw(frame.start, frame.end);
    this.view.place(frame.offset(this.sample, anchors, lines.totalLines, this.readScrollTop), state.geometry.spacerPx);
    this.view.drawCaret(frame.start, frame.end);
    lines.prune(frame.start, frame.end, state.carets.lines());
  }

  private sampleViewport(): void {
    const { viewport } = this.context;
    this.sample.scrollTop = viewport.scrollTop();
    this.sample.clientHeight = viewport.clientHeight();
    this.sample.scrollHeight = viewport.scrollHeight();
  }
}

import { formatText } from "../../protocol/format-text";
import { clampPercent, megabytes, percentOf } from "../domain/format-numbers";
import { CaretController } from "./CaretController";
import { EditorContext } from "./EditorContext";
import { HostEventOf } from "./host-events";
import { LineHighlighter } from "./LineHighlighter";
import { LinesView } from "./ports/LinesView";
import { ProgressView } from "./ports/ProgressView";
import { StatusView } from "./ports/StatusView";
import { Renderer } from "./Renderer";
import { ReplaceController } from "./ReplaceController";
import { ScrollController } from "./ScrollController";
import { SearchController } from "./SearchController";
import { ViewReload } from "./ViewReload";

const progressLingerMs = 600;

export interface DocumentParts {
  readonly lines: LinesView;
  readonly progress: ProgressView;
  readonly status: StatusView;
  readonly highlighter: LineHighlighter;
  readonly renderer: Renderer;
  readonly scroll: ScrollController;
  readonly search: SearchController;
  readonly replace: ReplaceController;
  readonly caret: CaretController;
  readonly reload: ViewReload;
}

/** The file's life as the host reports it: indexing, lines, edits applied. */
export class DocumentEvents {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: DocumentParts,
  ) {}

  onIndexing(event: HostEventOf<"indexing">): void {
    this.parts.progress.show();
    if (event.state === "start") {
      this.showIndexing(0);
      this.parts.status.setStatus(this.context.text.indexing);
    } else {
      this.showIndexing(percentOf(event.bytesRead, event.totalBytes));
    }
  }

  onReady(event: HostEventOf<"ready">): void {
    const { state, scheduler, text } = this.context;
    const { progress, renderer, search, replace, lines } = this.parts;
    state.lines.totalLines = event.totalLines;
    state.sync.restart(event.rev, event.seen);
    this.parts.reload.dropLines();
    this.parts.highlighter.setLanguage(event.language);
    state.geometry.lineHeight = lines.measure();
    lines.fitGutter(state.lines.totalLines);
    this.parts.scroll.resizeSpacer();
    progress.fill(100, text.done);
    scheduler.after(progressLingerMs, () => progress.hide());
    this.parts.status.setStatus(formatText(text.opened, event.fileName, megabytes(event.totalBytes)));
    state.indexReady = true;
    // A caret from the start lets the first keystroke edit, as in any editor.
    if (!state.caret.head && state.lines.totalLines > 0) state.caret.head = { line: 0, col: 0 };
    renderer.render();
    if (state.search.pending) {
      state.search.pending = false;
      search.run();
    }
    replace.flushPending();
  }

  /** An answer for a request made before the lines were renumbered is
   *  obsolete, and whatever is visible was asked again since. */
  onLines(event: HostEventOf<"lines">): void {
    const { state } = this.context;
    if (!Array.isArray(event.lines)) return;
    const request = state.lines.settle(event.requestId);
    if (!request || request.epoch !== state.sync.epoch) return;
    state.lines.landed(request);
    // An accepted answer carries the line count.
    if (Number.isInteger(event.totalLines) && event.totalLines >= 0 && event.totalLines !== state.lines.totalLines) {
      this.parts.reload.takeTotalLines(event.totalLines);
      this.parts.caret.clampToFile();
    }
    for (let i = 0; i < event.lines.length; i++) {
      const line = event.start + i;
      // Edited here since it was asked for.
      if (state.sync.allows(line, event.requestId)) state.lines.set(line, event.lines[i]);
    }
    if (request.start < state.visibleEnd && request.end > state.visibleStart) this.parts.renderer.schedule();
  }

  /** One line changed in the host: an undo or a redo of a line edit. */
  onInvalidate(event: HostEventOf<"invalidate">): void {
    const { state } = this.context;
    state.sync.adopt(event.rev);
    // The carets Ctrl+D added may stand on text the undo changed.
    state.carets.collapse();
    if (state.sync.sawAll(event.seen)) {
      state.lines.invalidate(event.line);
      this.parts.reload.touch(event.line);
    } else {
      // Edits of this view crossed it on the wire: they carry the previous
      // revision and will not apply, yet they are shown.
      this.parts.reload.dropLines();
    }
    this.parts.renderer.schedule();
  }

  /** The host's word on the line structure: the answer to an `editRange`
   *  (applied, or `undone`: turned down), or a change not made here (an
   *  undo, a revert, a redo with `resync`). Then the view reloads, unless
   *  it already shows the applied edit. */
  onEditRangeApplied(event: HostEventOf<"editRangeApplied">): void {
    const { state } = this.context;
    state.sync.adopt(event.rev);
    const awaited = state.sync.rangeReplyWanted !== 0 && event.requestId === state.sync.rangeReplyWanted;
    if (awaited) state.sync.rangeReplyWanted = 0;
    // While a later edit is on its way, this view is ahead of the message.
    const settled = state.sync.sawAll(event.seen);
    if (settled) this.parts.reload.takeTotalLines(event.totalLines);
    if (!awaited && !event.undone && !event.resync) return;
    this.parts.reload.dropLines();
    state.search.hits.clear();
    if (settled) this.placeCaret(event);
    this.parts.renderer.render();
  }

  private placeCaret(event: HostEventOf<"editRangeApplied">): void {
    const { caretLine, caretCol } = event;
    this.parts.caret.clampToFile();
    if (Number.isInteger(caretLine) && Number.isInteger(caretCol) && this.context.state.lines.totalLines > 0) {
      this.parts.caret.placeAndReveal({ line: caretLine as number, col: caretCol as number });
    }
  }

  onError(event: HostEventOf<"error">): void {
    this.parts.status.setStatus(formatText(this.context.text.error, event.message));
  }

  private showIndexing(percent: number): void {
    this.parts.progress.fill(clampPercent(percent), formatText(this.context.text.indexingPercent, percent.toFixed(1)));
  }
}

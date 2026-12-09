import { formatText } from "../../protocol/format-text";
import { clampPercent, megabytes, percentOf } from "../domain/format-numbers";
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
    const { progress, renderer, search, replace } = this.parts;
    state.lines.totalLines = event.totalLines;
    this.parts.highlighter.setLanguage(event.language);
    state.geometry.lineHeight = this.parts.lines.measure();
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

  onLines(event: HostEventOf<"lines">): void {
    const { state } = this.context;
    state.lines.receive(event.start, event.lines);
    if (event.start < state.visibleEnd && event.start + event.lines.length > state.visibleStart) {
      this.parts.renderer.render();
    }
  }

  onInvalidate(event: HostEventOf<"invalidate">): void {
    this.context.state.lines.invalidate(event.line);
    this.parts.renderer.render();
  }

  /** The host's word on an `editRange`: it has the line count; after an undo
   *  the optimistic cache is stale and is fetched again. */
  onEditRangeApplied(event: HostEventOf<"editRangeApplied">): void {
    const { state } = this.context;
    if (event.totalLines !== state.lines.totalLines) {
      state.lines.totalLines = event.totalLines;
      this.parts.scroll.resizeSpacer();
    }
    if (!event.undone) return;
    state.lines.clear();
    state.search.hits.clear();
    this.parts.renderer.render();
  }

  onError(event: HostEventOf<"error">): void {
    this.parts.status.setStatus(formatText(this.context.text.error, event.message));
  }

  private showIndexing(percent: number): void {
    this.parts.progress.fill(clampPercent(percent), formatText(this.context.text.indexingPercent, percent.toFixed(1)));
  }
}

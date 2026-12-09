import { formatText } from "../../protocol/format-text";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { clampPercent, megabytes, percentOf } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { HostEventOf } from "./host-events";
import { ReplaceView } from "./ports/ReplaceView";
import { SearchView } from "./ports/SearchView";
import { StatusView } from "./ports/StatusView";
import { Renderer } from "./Renderer";
import { SaveController } from "./SaveController";
import { ScrollController } from "./ScrollController";
import { SearchController } from "./SearchController";

export interface ReplaceParts {
  readonly view: ReplaceView;
  readonly searchView: SearchView;
  readonly search: SearchController;
  readonly status: StatusView;
  readonly save: SaveController;
  readonly renderer: Renderer;
  readonly scroll: ScrollController;
}

/** Replace All: the host confirms, rewrites the file and reindexes it. */
export class ReplaceController {
  private pending: ReplaceQuery | null = null;

  constructor(
    private readonly context: EditorContext,
    private readonly parts: ReplaceParts,
  ) {}

  run(): void {
    const { state, host, text } = this.context;
    const { view, searchView } = this.parts;
    const { query, isRegex, caseSensitive, wholeWord } = searchView.query();
    if (!query || view.isBusy()) return;
    const replace: ReplaceQuery = { query, replacement: view.replacement(), isRegex, caseSensitive, wholeWord };
    if (!state.indexReady) {
      this.pending = replace;
      view.setNote(text.waitingForIndexing);
      return;
    }
    // window.confirm() is disabled in webviews: the host asks the user.
    view.setBusy(true);
    view.setNote(text.confirming);
    host.post({ type: "confirmReplaceAll", ...replace });
  }

  /** Runs the Replace All asked for while the file was indexing. */
  flushPending(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    const { view } = this.parts;
    view.setBusy(true);
    view.setNote("");
    this.showProgress(0, 0, undefined);
    this.lock(true);
    this.context.host.post({ type: "replaceAll", ...pending });
  }

  onProgress(event: HostEventOf<"replaceProgress">): void {
    this.showProgress(percentOf(event.bytesProcessed, event.totalBytes), event.replacements, event.stage);
    this.parts.view.setNote("");
  }

  onReindex(): void {
    this.showProgress(0, undefined, "reindex");
  }

  onDone(event: HostEventOf<"replaceDone">): void {
    const { state, text } = this.context;
    this.finish(formatText(text.replacements, event.replacements.toLocaleString()));
    // The host rewrote the file: drop the cached lines and search the new text.
    state.lines.totalLines = event.totalLines;
    this.parts.scroll.resizeSpacer();
    state.lines.clear();
    state.search.reset();
    this.parts.save.setDirty(false);
    this.parts.status.setStatus(formatText(text.savedAfterReplace, megabytes(event.totalBytes)));
    this.parts.renderer.render();
    if (this.parts.searchView.query().query) this.parts.search.run();
  }

  onError(event: HostEventOf<"replaceError">): void {
    this.finish("");
    this.parts.status.setStatus(formatText(this.context.text.replaceError, event.message));
  }

  onCancelled(): void {
    this.finish("");
  }

  private finish(note: string): void {
    const { view } = this.parts;
    view.setBusy(false);
    this.lock(false);
    view.hideProgress();
    view.setNote(note);
  }

  /** Blocks editing: a local edit would be overwritten by the rewritten file. */
  private lock(locked: boolean): void {
    this.context.state.replaceLocked = locked;
    this.parts.view.setLocked(locked);
  }

  private showProgress(percent: number, replacements: number | undefined, stage: "reindex" | undefined): void {
    const { text } = this.context;
    const clamped = clampPercent(percent);
    const shown = clamped.toFixed(1);
    let label = formatText(text.replacingPercent, shown);
    if (stage === "reindex") label = formatText(text.reindexingPercent, shown);
    else if (replacements != null) label = formatText(text.replacingPercentCount, shown, replacements.toLocaleString());
    this.parts.view.showProgress(clamped, label);
  }
}

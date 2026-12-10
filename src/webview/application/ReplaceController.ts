import { formatText } from "../../protocol/format-text";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { clampPercent, megabytes, percentOf } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { HostEventOf } from "./host-events";
import { ReplaceView } from "./ports/ReplaceView";
import { SearchView } from "./ports/SearchView";
import { StatusView } from "./ports/StatusView";
import { CaretController } from "./CaretController";
import { Renderer } from "./Renderer";
import { SaveController } from "./SaveController";
import { SearchController } from "./SearchController";
import { ViewReload } from "./ViewReload";

export interface ReplaceParts {
  readonly view: ReplaceView;
  readonly searchView: SearchView;
  readonly search: SearchController;
  readonly status: StatusView;
  readonly save: SaveController;
  readonly renderer: Renderer;
  readonly reload: ViewReload;
  readonly caret: CaretController;
}

/** Replace All: the host confirms, then rewrites the file in a worker that
 *  hands the new index back with it. */
export class ReplaceController {
  private pending: ReplaceQuery | null = null;

  constructor(
    private readonly context: EditorContext,
    private readonly parts: ReplaceParts,
  ) {}

  run(): void {
    const { state, text } = this.context;
    const { view, searchView } = this.parts;
    const { query, isRegex, caseSensitive, wholeWord } = searchView.query();
    if (!query || view.isBusy()) return;
    const replace: ReplaceQuery = { query, replacement: view.replacement(), isRegex, caseSensitive, wholeWord };
    if (!state.indexReady) {
      this.pending = replace;
      view.setNote(text.waitingForIndexing);
      return;
    }
    this.ask(replace);
  }

  /** Runs the Replace All asked for while the file was indexing. */
  flushPending(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.ask(pending);
  }

  /** The file is being rewritten: editing waits until it is done (banner
   *  and lock), search and scrolling stay available. */
  onProgress(event: HostEventOf<"replaceProgress">): void {
    if (!this.context.state.replaceLocked) this.lock(true);
    this.parts.view.setBusy(true);
    this.showProgress(percentOf(event.bytesProcessed, event.totalBytes), event.replacements);
    this.parts.view.setNote("");
  }

  /** The host rewrote the file: the loaded lines go, and the search runs
   *  again on the new text. */
  onDone(event: HostEventOf<"replaceDone">): void {
    const { state, text } = this.context;
    const { reload } = this.parts;
    this.finish(formatText(text.replacements, event.replacements.toLocaleString()));
    state.sync.adopt(event.rev);
    const settled = state.sync.sawAll(event.seen);
    if (settled) reload.takeTotalLines(event.totalLines);
    reload.dropLines();
    if (settled) this.parts.caret.clampToFile();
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

  /** window.confirm() is disabled in webviews: the host asks the user
   *  natively, and editing locks at the first progress. */
  private ask(replace: ReplaceQuery): void {
    const { view } = this.parts;
    view.setBusy(true);
    view.setNote(this.context.text.confirming);
    this.context.host.post({ type: "confirmReplaceAll", ...replace });
  }

  private showProgress(percent: number, replacements: number | undefined): void {
    const { text } = this.context;
    const clamped = clampPercent(percent);
    const shown = clamped.toFixed(1);
    const label =
      replacements != null ? formatText(text.replacingPercentCount, shown, replacements.toLocaleString()) : formatText(text.replacingPercent, shown);
    this.parts.view.showProgress(clamped, label);
  }
}

import { formatText } from "../../protocol/format-text";
import { HitDirection } from "../../protocol/WebviewRequest";
import { clampPercent } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { SearchView } from "./ports/SearchView";
import { Renderer } from "./Renderer";

const typingPauseMs = 250;

/** The search bar: the host searches the whole file, the webview follows
 *  its count and asks for the hits it draws. */
export class SearchController {
  private typingTimer = 0;

  constructor(
    private readonly context: EditorContext,
    private readonly view: SearchView,
    private readonly renderer: Renderer,
  ) {}

  open(withReplace: boolean): void {
    this.view.open(withReplace);
  }

  isOpen(): boolean {
    return this.view.isOpen();
  }

  close(): void {
    const { state, host, viewport } = this.context;
    this.view.close();
    state.search.reset();
    this.view.setCount("");
    this.view.hideProgress();
    host.post({ type: "cancelSearch" });
    this.renderer.render();
    viewport.focus();
  }

  onQueryTyped(): void {
    const { scheduler } = this.context;
    scheduler.cancel(this.typingTimer);
    this.typingTimer = scheduler.after(typingPauseMs, () => this.run());
  }

  /** Enter: searches when there are no hits yet, else steps to the next one. */
  submit(backwards: boolean): void {
    if (this.context.state.search.totalHits === 0) this.run();
    else this.navigate(backwards ? "prev" : "next");
  }

  run(): void {
    const { state, host, text } = this.context;
    const search = state.search;
    search.reset();
    const query = this.view.query();
    if (!query.query) {
      this.view.setCount("");
      this.view.hideProgress();
      search.pending = false;
      this.renderer.render();
      return;
    }
    if (!state.indexReady) {
      // Line numbers may still move until the index is complete.
      search.pending = true;
      this.view.setCount(text.waitingForIndexing);
      this.view.hideProgress();
      return;
    }
    search.pending = false;
    search.active = true;
    this.view.setCount("…");
    this.showProgress(0);
    search.searchId = state.ids.next();
    const { isRegex, caseSensitive, wholeWord } = query;
    host.post({ type: "search", requestId: search.searchId, query: query.query, isRegex, caseSensitive, wholeWord });
  }

  navigate(direction: HitDirection): void {
    const { state, host } = this.context;
    const search = state.search;
    if (search.totalHits === 0) return;
    search.navId = state.ids.next();
    host.post({ type: "queryHitNav", requestId: search.navId, direction, currentIndex: search.currentIndex });
  }

  showProgress(percent: number): void {
    const clamped = clampPercent(percent);
    this.view.showProgress(clamped, formatText(this.context.text.searchingPercent, clamped.toFixed(1)));
  }

  hideProgress(): void {
    this.view.hideProgress();
  }
}

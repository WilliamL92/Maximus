import { formatText } from "../../protocol/format-text";
import { percentOf } from "../domain/format-numbers";
import { EditorContext } from "./EditorContext";
import { HitLoader } from "./HitLoader";
import { HostEventOf } from "./host-events";
import { SearchView } from "./ports/SearchView";
import { Renderer } from "./Renderer";
import { ScrollController } from "./ScrollController";
import { SearchController } from "./SearchController";

export interface SearchResultsParts {
  readonly view: SearchView;
  readonly search: SearchController;
  readonly hitLoader: HitLoader;
  readonly renderer: Renderer;
  readonly scroll: ScrollController;
}

/** The host's answers to a search; one for an older request is dropped. */
export class SearchResults {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: SearchResultsParts,
  ) {}

  onCount(event: HostEventOf<"searchCount">): void {
    if (event.requestId !== this.context.state.search.searchId) return;
    this.parts.view.setCount(formatText(this.context.text.foundSoFar, event.count.toLocaleString()));
  }

  onProgress(event: HostEventOf<"searchProgress">): void {
    if (event.requestId !== this.context.state.search.searchId) return;
    this.parts.search.showProgress(percentOf(event.bytesRead, event.totalBytes));
  }

  /** A search done while none was active is the host counting again after
   *  the file changed: the view stays where it is. */
  onDone(event: HostEventOf<"searchDone">): void {
    const { state, text } = this.context;
    const search = state.search;
    if (event.requestId !== search.searchId) return;
    const again = !search.active;
    search.active = false;
    search.totalHits = event.totalHits;
    if (search.current && search.current.index >= search.totalHits) search.current = null;
    if (search.totalHits === 0) this.parts.view.setCount(text.noResults);
    else {
      this.showCount();
      // Ranges asked for while the search ran came back empty: drop them, or
      // the window looks loaded and the first hit is never highlighted.
      search.hits.forget();
      if (!again) this.parts.search.navigate("first");
      this.parts.hitLoader.request(true);
    }
    this.parts.search.hideProgress();
    this.parts.renderer.schedule();
  }

  onHitsRange(event: HostEventOf<"hitsRange">): void {
    const search = this.context.state.search;
    if (event.requestId !== search.rangeId) return;
    search.hits.fill(event.lineFrom, event.lineTo, event.hits);
    this.parts.renderer.schedule();
  }

  onHitNav(event: HostEventOf<"hitNav">): void {
    const { state, text } = this.context;
    const search = state.search;
    if (event.requestId !== search.navId) return;
    const hit = event.hit;
    search.current = hit;
    search.totalHits = event.total;
    if (event.total === 0) this.parts.view.setCount(text.noResults);
    else this.showCount();
    if (!hit) return;
    this.parts.scroll.jumpToLine(hit.line);
    this.parts.hitLoader.request(true);
  }

  /** The current hit's rank, or how many there are without one. */
  private showCount(): void {
    const { state, text } = this.context;
    const { current, totalHits } = state.search;
    const total = totalHits.toLocaleString();
    this.parts.view.setCount(current ? formatText(text.hitPosition, (current.index + 1).toLocaleString(), total) : formatText(text.found, total));
  }
}

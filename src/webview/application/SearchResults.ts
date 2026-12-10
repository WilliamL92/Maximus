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

  onDone(event: HostEventOf<"searchDone">): void {
    const { state, text } = this.context;
    const search = state.search;
    if (event.requestId !== search.searchId) return;
    search.active = false;
    search.totalHits = event.totalHits;
    search.truncated = event.truncated === true;
    if (search.totalHits === 0) {
      this.parts.view.setCount(text.noResults);
      search.current = null;
    } else {
      this.parts.view.setCount(formatText(text.found, this.total()));
      this.parts.view.setCountTitle(this.countTitle());
      // Ranges asked for while the search ran came back empty: drop them, or
      // the window looks loaded and the first hit is never highlighted.
      search.hits.forget();
      this.parts.search.navigate("first");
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
    if (!hit) {
      search.current = null;
      this.parts.view.setCount(text.noResults);
      return;
    }
    search.current = hit;
    const position = formatText(text.hitPosition, (hit.index + 1).toLocaleString(), this.total(event.total));
    this.parts.view.setCount(position);
    this.parts.view.setCountTitle(this.countTitle());
    this.parts.scroll.jumpToLine(hit.line);
    this.parts.hitLoader.request(true);
  }

  /** A "+" says the host stopped collecting hits: there are more. */
  private total(count = this.context.state.search.totalHits): string {
    return `${count.toLocaleString()}${this.context.state.search.truncated ? "+" : ""}`;
  }

  private countTitle(): string {
    return this.context.state.search.truncated ? this.context.text.tooManyHits : "";
  }
}

import { HitView } from "../../protocol/HostEvent";
import { HitWindow, LineHit } from "./HitWindow";

/** The search as the webview follows it: a count, the current hit and the
 *  ids that tell a late answer from the one awaited. */
export class SearchState {
  totalHits = 0;
  /** Started here and not done yet; a search done while not active is the
   *  host counting again after the file changed. */
  active = false;
  /** Asked for before the index was ready; runs once it is. */
  pending = false;
  current: HitView | null = null;
  searchId = 0;
  rangeId = 0;
  navId = 0;
  readonly hits = new HitWindow();

  get currentIndex(): number {
    return this.current === null ? -1 : this.current.index;
  }

  isCurrent(hit: LineHit): boolean {
    return this.current !== null && this.current.index === hit.index;
  }

  /** Answers still on their way are dropped: no request has id 0. */
  reset(): void {
    this.totalHits = 0;
    this.current = null;
    this.hits.clear();
    this.active = false;
    this.searchId = 0;
    this.rangeId = 0;
    this.navId = 0;
  }
}

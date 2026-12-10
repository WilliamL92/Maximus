import { HitView } from "../../protocol/HostEvent";
import { HitWindow, LineHit } from "./HitWindow";

/** The search as the webview follows it: a count, the current hit and the
 *  ids that tell a late answer from the one awaited. */
export class SearchState {
  totalHits = 0;
  /** The host stopped collecting hits: there are more than it lists. */
  truncated = false;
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

  reset(): void {
    this.totalHits = 0;
    this.truncated = false;
    this.current = null;
    this.hits.clear();
    this.active = false;
  }
}

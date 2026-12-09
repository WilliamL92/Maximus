import { EditorContext } from "./EditorContext";

const pad = 100;
const debounceMs = 60;

/** Asks the host for the hits around the view; the debounce keeps a fast
 *  scroll from flooding it with ranges nobody looks at. */
export class HitLoader {
  private debounce = 0;

  constructor(private readonly context: EditorContext) {}

  request(immediate: boolean): void {
    const { state, host, scheduler } = this.context;
    const { search, lines } = state;
    if (!search.active && search.totalHits === 0) return;
    const lineFrom = Math.max(0, state.visibleStart - pad);
    const lineTo = Math.min(lines.totalLines - 1, state.visibleEnd + pad);
    if (search.hits.covers(lineFrom, lineTo)) return;
    if (this.debounce) scheduler.cancel(this.debounce);
    const fire = (): void => {
      search.rangeId = state.ids.next();
      host.post({ type: "queryHitsRange", requestId: search.rangeId, lineFrom, lineTo });
    };
    if (immediate) fire();
    else this.debounce = scheduler.after(debounceMs, fire);
  }
}

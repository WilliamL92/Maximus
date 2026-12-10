import { EditorContext } from "./EditorContext";
import { LineLoader } from "./LineLoader";
import { LinesView } from "./ports/LinesView";
import { ScrollController } from "./ScrollController";

export interface ReloadParts {
  readonly lines: LinesView;
  readonly scroll: ScrollController;
  readonly lineLoader: LineLoader;
}

/** Keeps the loaded lines true to the host's document when their numbers
 *  or their content change under them. */
export class ViewReload {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: ReloadParts,
  ) {}

  /** Line numbers changed: answers on their way are obsolete. */
  renumber(): void {
    const { state } = this.context;
    state.sync.renumber();
    state.lines.forgetInFlight();
  }

  /** Forgets every loaded line: content or numbering changed wholesale. */
  dropLines(): void {
    this.renumber();
    this.context.state.carets.collapse();
    this.context.state.lines.clear();
    this.parts.lines.forgetDrawn();
  }

  /** `line` changed here: an older answer must not overwrite it. */
  touch(line: number): void {
    const { state } = this.context;
    state.sync.guard(line, state.ids.peek());
  }

  takeTotalLines(totalLines: unknown): void {
    const { lines } = this.context.state;
    if (!Number.isInteger(totalLines) || (totalLines as number) < 0 || totalLines === lines.totalLines) return;
    lines.totalLines = totalLines as number;
    this.parts.lines.fitGutter(lines.totalLines);
    this.parts.scroll.resizeSpacer();
  }

  /** After a save the file holds what is shown: nothing needs redrawing. As
   *  a net against drift, lines away from the view are forgotten (not the
   *  carets', so a key typed there never waits) and those shown read again
   *  in the background; the answer never overwrites a line edited meanwhile. */
  refreshAfterSave(): void {
    const { state } = this.context;
    const low = state.visibleStart;
    const high = Math.min(state.lines.totalLines, state.visibleEnd);
    state.lines.keepOnly(low, high, state.carets.lines());
    if (high > low) this.parts.lineLoader.request(low, high);
  }
}

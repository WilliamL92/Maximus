import { RangeEdit, TextPosition } from "../domain/TextPosition";
import { EditorContext } from "./EditorContext";
import { SaveController } from "./SaveController";
import { ScrollController } from "./ScrollController";
import { ViewReload } from "./ViewReload";

export interface SenderParts {
  readonly save: SaveController;
  readonly scroll: ScrollController;
  readonly reload: ViewReload;
}

/** Changes the cached text at once and mirrors the change to the host,
 *  which stays the source of truth: every edit carries the revision and
 *  the text it was computed from. */
export class EditSender {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: SenderParts,
  ) {}

  /** A whole line; the line count stays. */
  line(line: number, content: string, prev: string): void {
    const { state, host } = this.context;
    state.lines.set(line, content);
    this.parts.reload.touch(line);
    state.sync.editsSent++;
    host.post({ type: "edit", line, content, prev, rev: state.sync.rev });
    this.parts.save.setDirty(true);
  }

  /** An edit that may change the line count: shown at once when both end
   *  lines are cached, then reconciled with the host's `editRangeApplied`;
   *  otherwise that answer reloads the view and places the caret. Returns
   *  where the edit's text ends once shown. */
  range(edit: RangeEdit): TextPosition | null {
    const { state, host } = this.context;
    const { fromLine, fromCol, toLine, toCol, replacement } = edit;
    const requestId = state.ids.next();
    const fromText = state.lines.get(fromLine);
    const toText = fromLine === toLine ? fromText : state.lines.get(toLine);
    const shown = fromText !== undefined && toText !== undefined;
    const landed = shown ? this.show(edit) : null;
    if (!shown) state.sync.rangeReplyWanted = requestId;
    this.parts.save.setDirty(true);
    state.sync.editsSent++;
    // What the edit was computed from: the host checks it.
    const expectFrom = shown ? fromText : undefined;
    const expectTo = shown && toLine !== fromLine ? toText : undefined;
    host.post({ type: "editRange", fromLine, fromCol, toLine, toCol, replacement, requestId, rev: state.sync.rev, expectFrom, expectTo });
    return landed;
  }

  private show(edit: RangeEdit): TextPosition | null {
    const { state } = this.context;
    // Requests on their way were numbered before this edit.
    this.parts.reload.renumber();
    const spliced = state.lines.splice(edit);
    if (!spliced) return null;
    // The lines moved: the hit window no longer matches its line numbers.
    if (spliced.delta !== 0) state.search.hits.clear();
    this.parts.scroll.resizeSpacer();
    return spliced.caret;
  }
}

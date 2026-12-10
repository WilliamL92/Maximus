import { DeleteDirection, EditPlan, planDelete, planInsert } from "../domain/edit-plan";
import { RangeEdit } from "../domain/TextPosition";
import { CaretController } from "./CaretController";
import { EditorContext } from "./EditorContext";
import { LineLoader } from "./LineLoader";
import { Renderer } from "./Renderer";
import { SaveController } from "./SaveController";
import { ScrollController } from "./ScrollController";
import { ViewReload } from "./ViewReload";

export interface EditParts {
  readonly lineLoader: LineLoader;
  readonly caret: CaretController;
  readonly save: SaveController;
  readonly scroll: ScrollController;
  readonly renderer: Renderer;
  readonly reload: ViewReload;
}

/** Typing at the caret. Each keystroke changes the cached line at once and
 *  is mirrored to the host, which stays the source of truth: every edit
 *  carries the revision and the text it was computed from. */
export class EditController {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: EditParts,
  ) {}

  /** Inserts `text` at the caret, over the selection if any; false when the
   *  keystroke was not used. */
  insert(text: string): boolean {
    const { state } = this.context;
    const head = state.caret.head;
    if (!state.indexReady || state.replaceLocked || !head) return false;
    // A range edit waits for its answer: the view is not up to date yet.
    if (state.sync.rangeReplyWanted) return true;
    const plan = planInsert(text, head, state.caret.range(), state.lines);
    if (plan.kind !== "fetch") return this.apply(plan);
    this.parts.lineLoader.request(plan.start, plan.end);
    return false;
  }

  remove(direction: DeleteDirection): boolean {
    const { state } = this.context;
    const head = state.caret.head;
    if (state.replaceLocked || !state.indexReady || !head) return false;
    if (state.sync.rangeReplyWanted) return true;
    return this.apply(planDelete(direction, head, state.caret.range(), state.lines));
  }

  private apply(plan: EditPlan): boolean {
    if (plan.kind === "range") this.editRange(plan.edit);
    else if (plan.kind === "line") this.editLine(plan);
    else if (plan.kind === "fetch") this.parts.lineLoader.request(plan.start, plan.end);
    return true;
  }

  private editLine({ line, content, prev, caretCol }: Extract<EditPlan, { kind: "line" }>): void {
    const { state, host } = this.context;
    state.lines.set(line, content);
    this.parts.reload.touch(line);
    state.sync.editsSent++;
    host.post({ type: "edit", line, content, prev, rev: state.sync.rev });
    this.parts.save.setDirty(true);
    if (caretCol === null) this.parts.renderer.schedule();
    else this.parts.caret.place({ line, col: caretCol }, false);
  }

  /** An edit that may change the line count: shown at once when both end
   *  lines are loaded, then reconciled with the host's `editRangeApplied`;
   *  otherwise that answer reloads the view and places the caret. */
  private editRange(edit: RangeEdit): void {
    const { state, host } = this.context;
    const { fromLine, fromCol, toLine, toCol, replacement } = edit;
    const requestId = state.ids.next();
    const fromText = state.lines.get(fromLine);
    const toText = fromLine === toLine ? fromText : state.lines.get(toLine);
    const shown = fromText !== undefined && toText !== undefined;
    if (shown) this.show(edit);
    else state.sync.rangeReplyWanted = requestId;
    this.parts.save.setDirty(true);
    state.sync.editsSent++;
    // What the edit was computed from: the host checks it.
    const expectFrom = shown ? fromText : undefined;
    const expectTo = shown && toLine !== fromLine ? toText : undefined;
    host.post({ type: "editRange", fromLine, fromCol, toLine, toCol, replacement, requestId, rev: state.sync.rev, expectFrom, expectTo });
  }

  private show(edit: RangeEdit): void {
    const { state } = this.context;
    // Requests on their way were numbered before this edit.
    this.parts.reload.renumber();
    const spliced = state.lines.splice(edit);
    if (!spliced) return;
    // The lines moved: the hit window no longer matches its line numbers.
    if (spliced.delta !== 0) state.search.hits.clear();
    this.parts.scroll.resizeSpacer();
    this.parts.caret.place(spliced.caret, false);
  }
}

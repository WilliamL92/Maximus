import { DeleteDirection, EditPlan, planDelete, planInsert } from "../domain/edit-plan";
import { CaretController } from "./CaretController";
import { EditorContext } from "./EditorContext";
import { EditSender } from "./EditSender";
import { LineIndent } from "./LineIndent";
import { LineLoader } from "./LineLoader";
import { MultiCaretEdit } from "./MultiCaretEdit";
import { Renderer } from "./Renderer";

export interface EditParts {
  readonly lineLoader: LineLoader;
  readonly caret: CaretController;
  readonly sender: EditSender;
  readonly multi: MultiCaretEdit;
  readonly indent: LineIndent;
  readonly renderer: Renderer;
}

/** Typing at the caret, or at every caret once Ctrl+D added some. Each
 *  keystroke changes the cached text at once and is mirrored to the host. */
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
    if (state.carets.multiple) return this.parts.multi.type({ insert: text });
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
    if (state.carets.multiple) return this.parts.multi.type({ remove: direction });
    return this.apply(planDelete(direction, head, state.caret.range(), state.lines));
  }

  /** As in VS Code: Shift+Tab, or Tab over a selection of several lines,
   *  moves the lines by a tab stop; Tab alone types a tab. */
  tab(outdent: boolean): boolean {
    const { state } = this.context;
    const overLines = state.carets.all().some((caret) => {
      const range = caret.range();
      return range !== null && range.toLine > range.fromLine;
    });
    if (!outdent && !overLines) return this.insert("\t");
    if (state.replaceLocked || !state.indexReady || !state.caret.head) return false;
    if (state.sync.rangeReplyWanted) return true;
    return this.parts.indent.shift(outdent ? "out" : "in");
  }

  private apply(plan: EditPlan): boolean {
    if (plan.kind === "range") {
      const landed = this.parts.sender.range(plan.edit);
      if (landed) this.parts.caret.place(landed, false);
    } else if (plan.kind === "line") {
      this.parts.sender.line(plan.line, plan.content, plan.prev);
      if (plan.caretCol === null) this.parts.renderer.schedule();
      else this.parts.caret.place({ line: plan.line, col: plan.caretCol }, false);
    } else if (plan.kind === "fetch") this.parts.lineLoader.request(plan.start, plan.end);
    return true;
  }
}

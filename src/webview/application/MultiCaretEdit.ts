import { Caret } from "../domain/Caret";
import { MultiKey, planMultiEdit } from "../domain/multi-edit";
import { RangeEdit, TextRange } from "../domain/TextPosition";
import { EditorContext } from "./EditorContext";
import { EditSender } from "./EditSender";
import { LineLoader } from "./LineLoader";
import { Renderer } from "./Renderer";

export interface MultiEditParts {
  readonly sender: EditSender;
  readonly lineLoader: LineLoader;
  readonly renderer: Renderer;
}

function spanOf(caret: Caret): TextRange {
  const head = caret.head ?? { line: 0, col: 0 };
  return caret.range() ?? { fromLine: head.line, fromCol: head.col, toLine: head.line, toCol: head.col };
}

/** A key typed with several carets: the same edit at each, as in VS Code.
 *  When a caret's line is not cached, the key waits for it at every caret,
 *  so no caret is ever left out. */
export class MultiCaretEdit {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: MultiEditParts,
  ) {}

  /** True when the key was used. */
  type(key: MultiKey): boolean {
    const { state } = this.context;
    const carets = state.carets.all();
    const plan = planMultiEdit(carets.map(spanOf), key, state.lines);
    if (plan.kind === "fetch") {
      for (const line of plan.lines) state.lines.forEachMissingRun(line, line + 1, this.parts.lineLoader.request);
      return false;
    }
    for (const edit of plan.edits) this.send(edit);
    carets.forEach((caret, i) => caret.moveHead(plan.carets[i], false, false));
    state.carets.merge();
    state.carets.wordSearch = false;
    this.parts.renderer.schedule();
    return true;
  }

  /** One line keeps its line count: a line edit, whose undo survives a save. */
  private send(edit: RangeEdit): void {
    const text = this.context.state.lines.get(edit.fromLine);
    if (text === undefined || edit.fromLine !== edit.toLine || edit.replacement.includes("\n")) {
      this.parts.sender.range(edit);
      return;
    }
    this.parts.sender.line(edit.fromLine, text.slice(0, edit.fromCol) + edit.replacement + text.slice(edit.toCol), text);
  }
}

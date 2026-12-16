import { cutMark } from "../../protocol/clipboard";
import { IndentDirection, planIndent, ShiftedBlock, shiftedPosition } from "../domain/indent-lines";
import { EditorContext } from "./EditorContext";
import { EditSender } from "./EditSender";
import { LineLoader } from "./LineLoader";
import { Renderer } from "./Renderer";

export interface LineIndentParts {
  readonly sender: EditSender;
  readonly lineLoader: LineLoader;
  readonly renderer: Renderer;
}

/** Moves every line the carets touch by a tab stop, as Tab over lines and
 *  Shift+Tab do in VS Code. Lines that move together go as one edit, which
 *  one undo takes back; a lone line as a line edit, whose undo survives a
 *  save. */
export class LineIndent {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: LineIndentParts,
  ) {}

  shift(direction: IndentDirection): boolean {
    const { state, text } = this.context;
    const carets = state.carets.all();
    const options = { direction, tabSize: state.tabs.size, cutMark: cutMark(text.lineTruncated) };
    const plan = planIndent(
      carets.map((caret) => caret.span()),
      options,
      state.lines,
    );
    if (plan.kind === "fetch") {
      for (const { first, last } of plan.blocks) state.lines.forEachMissingRun(first, last + 1, this.parts.lineLoader.request);
    }
    if (plan.kind !== "edits") return true;
    for (let i = plan.blocks.length - 1; i >= 0; i--) this.send(plan.blocks[i]);
    for (const caret of carets) {
      if (caret.anchor) caret.anchor = shiftedPosition(caret.anchor, plan.blocks);
      if (caret.head) caret.moveHead(shiftedPosition(caret.head, plan.blocks), caret.anchor !== null, false);
    }
    state.carets.merge();
    state.carets.wordSearch = false;
    this.parts.renderer.schedule();
    return true;
  }

  private send({ first, before, after }: ShiftedBlock): void {
    if (before.length === 1) {
      this.parts.sender.line(first, after[0], before[0]);
      return;
    }
    const toCol = before[before.length - 1].length;
    this.parts.sender.range({ fromLine: first, fromCol: 0, toLine: first + before.length - 1, toCol, replacement: after.join("\n") });
  }
}

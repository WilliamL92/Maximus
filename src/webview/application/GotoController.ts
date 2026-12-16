import { formatText } from "../../protocol/format-text";
import { gotoHint, gotoPosition, parseGoto } from "../domain/goto-input";
import { CaretController } from "./CaretController";
import { EditorContext } from "./EditorContext";
import { GotoView } from "./ports/GotoView";
import { ScrollController } from "./ScrollController";

/** Go to Line (Ctrl+G), as in VS Code; no host round trip. */
export class GotoController {
  constructor(
    private readonly context: EditorContext,
    private readonly view: GotoView,
    private readonly scroll: ScrollController,
    private readonly caret: CaretController,
  ) {}

  /** Opened by the page's own Ctrl+G and again by VS Code's, which every
   *  key reaches too: the second time keeps what was typed meanwhile. */
  open(): void {
    const { state, text } = this.context;
    if (!state.indexReady) return;
    if (this.view.isOpen()) return this.view.focus();
    const head = state.caret.head;
    const placeholder = formatText(text.gotoPlaceholder, state.lines.totalLines.toLocaleString());
    this.view.open(head ? String(head.line + 1) : "", placeholder);
  }

  isOpen(): boolean {
    return this.view.isOpen();
  }

  close(): void {
    this.view.close();
    this.context.viewport.focus();
  }

  showHint(): void {
    const { state, text } = this.context;
    this.view.setHint(gotoHint(parseGoto(this.view.value()), state.lines.totalLines, text));
  }

  apply(): void {
    const input = parseGoto(this.view.value());
    if (input.kind === "empty") return;
    if (input.kind === "invalid") {
      this.view.setHint(this.context.text.gotoInvalid);
      return;
    }
    const pos = gotoPosition(input, this.context.state.lines.totalLines);
    this.close();
    // The anchor centers the line exactly, then the caret moves without
    // scrolling the view again.
    this.scroll.jumpToLine(pos.line);
    this.caret.place(pos, false);
  }
}

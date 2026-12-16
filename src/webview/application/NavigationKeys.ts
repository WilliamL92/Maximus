import { CaretController } from "./CaretController";
import { EditController } from "./EditController";
import { EditorContext } from "./EditorContext";
import { ScrollController } from "./ScrollController";

/** A key press as the controllers read it; a KeyboardEvent is one. */
export interface KeyPress {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** Keys aimed at the text: caret moves (Shift extends the selection, Ctrl
 *  reaches the file's ends) and typing. */
export class NavigationKeys {
  constructor(
    private readonly context: EditorContext,
    private readonly caret: CaretController,
    private readonly edit: EditController,
    private readonly scroll: ScrollController,
  ) {}

  /** True when the key was used: the caller prevents its default. */
  onKey(press: KeyPress, inTextField: boolean): boolean {
    const { state } = this.context;
    if (!state.indexReady || inTextField) return false;
    this.scroll.noteKeyScroll();
    if (!state.caret.head) state.caret.head = { line: state.firstVisible, col: 0 };
    const ctrl = press.ctrlKey || press.metaKey;
    return this.move(press.key, press.shiftKey, ctrl) || this.type(press, ctrl);
  }

  private move(key: string, extend: boolean, ctrl: boolean): boolean {
    switch (key) {
      case "ArrowDown":
      case "ArrowUp":
        this.caret.moveLines(key === "ArrowDown" ? 1 : -1, extend);
        return true;
      case "ArrowLeft":
      case "ArrowRight":
        this.caret.moveChars(key === "ArrowRight" ? 1 : -1, extend);
        return true;
      case "PageDown":
      case "PageUp":
        this.caret.moveLines(key === "PageDown" ? this.pageLines() : -this.pageLines(), extend);
        return true;
      case "Home":
        this.caret.home(ctrl, extend);
        return true;
      case "End":
        this.caret.end(ctrl, extend);
        return true;
      default:
        return false;
    }
  }

  private type(press: KeyPress, ctrl: boolean): boolean {
    switch (press.key) {
      case "Enter":
        return this.edit.insert("\n");
      case "Tab":
        return this.edit.tab(press.shiftKey);
      case "Backspace":
        return this.edit.remove("backward");
      case "Delete":
        // Shift+Delete is VS Code's Cut on Windows: its cut event deletes.
        return !press.shiftKey && this.edit.remove("forward");
      default:
        return !ctrl && !press.altKey && press.key.length === 1 && this.edit.insert(press.key);
    }
  }

  private pageLines(): number {
    const { viewport, state } = this.context;
    return Math.max(1, Math.floor(viewport.clientHeight() / state.geometry.lineHeight) - 1);
  }
}

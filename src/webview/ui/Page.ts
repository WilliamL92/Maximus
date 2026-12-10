import { Editor, EditorPorts } from "../application/Editor";
import { EditorState } from "../application/EditorState";
import { LineHighlighter } from "../application/LineHighlighter";
import { bindClipboard } from "./bind-clipboard";
import { bindKeys } from "./bind-keys";
import { bindPointer } from "./bind-pointer";
import { byId } from "./dom";
import { GotoBar } from "./GotoBar";
import { PointerLocator } from "./PointerLocator";
import { ProgressBar } from "./ProgressBar";
import { ReplaceBar } from "./ReplaceBar";
import { RowsView } from "./RowsView";
import { SearchBar } from "./SearchBar";
import { StatusBar } from "./StatusBar";
import { TextGrid } from "./TextGrid";
import { ViewportView } from "./ViewportView";

export type PagePorts = Omit<EditorPorts, "host" | "scheduler">;

/** The page's elements as views, and their events wired to the editor. */
export class Page {
  private readonly rendered = byId("rendered", HTMLElement);
  private readonly viewport = new ViewportView(byId("viewport", HTMLElement), byId("spacer", HTMLElement));
  private readonly grid = new TextGrid(this.rendered);
  private readonly status = new StatusBar();
  private readonly search = new SearchBar();
  private readonly replace = new ReplaceBar();
  private readonly goto = new GotoBar();

  constructor(
    private readonly state: EditorState,
    private readonly highlighter: LineHighlighter,
  ) {}

  ports(): PagePorts {
    return {
      viewport: this.viewport,
      lines: new RowsView(this.rendered, this.state, this.highlighter, this.grid),
      status: this.status,
      progress: new ProgressBar(),
      search: this.search,
      replace: this.replace,
      goto: this.goto,
    };
  }

  bind(editor: Editor): void {
    const viewport = this.viewport.element;
    viewport.addEventListener("scroll", () => editor.scroll.onScroll());
    viewport.addEventListener("wheel", () => editor.scroll.onWheel(), { passive: true });
    window.addEventListener("resize", () => {
      this.grid.forgetLayout();
      editor.scroll.onResize();
    });
    const locator = new PointerLocator(this.rendered, this.state, this.grid);
    bindPointer(editor.drag, viewport, locator);
    bindKeys(editor.keyboard);
    bindClipboard(editor.clipboard);
    this.status.saveButton.addEventListener("click", () => editor.save.request());
    this.search.bind(editor.search);
    this.replace.bind(editor.replace, editor.search);
    this.goto.bind(editor.goto);
  }
}

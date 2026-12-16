import { HostEvent } from "../../protocol/HostEvent";
import { WebviewText } from "../../protocol/webview-text";
import { CaretController } from "./CaretController";
import { ClipboardController } from "./ClipboardController";
import { DocumentEvents } from "./DocumentEvents";
import { FileProgress } from "./FileProgress";
import { DragController } from "./DragController";
import { EditController } from "./EditController";
import { EditSender } from "./EditSender";
import { EditorContext } from "./EditorContext";
import { EditorState } from "./EditorState";
import { GotoController } from "./GotoController";
import { HitLoader } from "./HitLoader";
import { HostEventHandlers, routeHostEvent } from "./host-events";
import { KeyboardController } from "./KeyboardController";
import { LineHighlighter } from "./LineHighlighter";
import { LineIndent } from "./LineIndent";
import { LineLoader } from "./LineLoader";
import { MultiCaretEdit } from "./MultiCaretEdit";
import { NavigationKeys } from "./NavigationKeys";
import { NextMatchController } from "./NextMatchController";
import { GotoView } from "./ports/GotoView";
import { HostPort } from "./ports/HostPort";
import { LinesView } from "./ports/LinesView";
import { ProgressView } from "./ports/ProgressView";
import { ReplaceView } from "./ports/ReplaceView";
import { Scheduler } from "./ports/Scheduler";
import { SearchView } from "./ports/SearchView";
import { StatusView } from "./ports/StatusView";
import { Viewport } from "./ports/Viewport";
import { Renderer } from "./Renderer";
import { ReplaceController } from "./ReplaceController";
import { SaveController } from "./SaveController";
import { ScrollController } from "./ScrollController";
import { SearchController } from "./SearchController";
import { SearchResults } from "./SearchResults";
import { ViewReload } from "./ViewReload";

export interface EditorPorts {
  readonly host: HostPort;
  readonly scheduler: Scheduler;
  readonly viewport: Viewport;
  readonly lines: LinesView;
  readonly status: StatusView;
  readonly progress: ProgressView;
  readonly search: SearchView;
  readonly replace: ReplaceView;
  readonly goto: GotoView;
}

export interface EditorSetup {
  readonly state: EditorState;
  readonly highlighter: LineHighlighter;
  readonly text: WebviewText;
  readonly bufferLines: number;
}

/** Builds the controllers around one state: what the page's events reach. */
export class Editor {
  readonly scroll: ScrollController;
  readonly caret: CaretController;
  readonly drag: DragController;
  readonly save: SaveController;
  readonly search: SearchController;
  readonly replace: ReplaceController;
  readonly goto: GotoController;
  readonly keyboard: KeyboardController;
  readonly clipboard: ClipboardController;
  private readonly handlers: HostEventHandlers;

  constructor(ports: EditorPorts, setup: EditorSetup) {
    const context: EditorContext = { ...ports, ...setup };
    const lineLoader = new LineLoader(context);
    const hitLoader = new HitLoader(context);
    const renderer = new Renderer(context, ports.lines, lineLoader, hitLoader);
    const scroll = new ScrollController(context, renderer);
    const caret = new CaretController(context, renderer, scroll);
    const reload = new ViewReload(context, { lines: ports.lines, scroll, lineLoader });
    const progress = new FileProgress(context, ports.progress);
    const save = new SaveController(context, { status: ports.status, progress, renderer, reload, caret });
    const search = new SearchController(context, ports.search, renderer);
    const sender = new EditSender(context, { save, scroll, reload });
    const multi = new MultiCaretEdit(context, { sender, lineLoader, renderer });
    const indent = new LineIndent(context, { sender, lineLoader, renderer });
    const edit = new EditController(context, { lineLoader, caret, sender, multi, indent, renderer });
    const nextMatch = new NextMatchController(context, { view: ports.search, scroll, renderer });
    const goto = new GotoController(context, ports.goto, scroll, caret);
    const replaceParts = { view: ports.replace, searchView: ports.search, status: ports.status };
    const replace = new ReplaceController(context, { ...replaceParts, search, save, renderer, reload, caret });
    const navigation = new NavigationKeys(context, caret, edit, scroll);
    const results = new SearchResults(context, { view: ports.search, search, hitLoader, renderer, scroll });
    const documentParts = { lines: ports.lines, progress, status: ports.status, caret, reload };
    const document = new DocumentEvents(context, { ...documentParts, highlighter: setup.highlighter, renderer, scroll, search, replace });
    this.scroll = scroll;
    this.caret = caret;
    this.drag = new DragController(context, caret, scroll);
    this.save = save;
    this.search = search;
    this.replace = replace;
    this.goto = goto;
    this.keyboard = new KeyboardController({ search, goto, save, caret, navigation, nextMatch });
    const clipboard = new ClipboardController(context, { edit, multi, caret, status: ports.status });
    this.clipboard = clipboard;
    this.handlers = {
      indexing: (event) => document.onIndexing(event),
      ready: (event) => document.onReady(event),
      lines: (event) => document.onLines(event),
      invalidate: (event) => document.onInvalidate(event),
      editRangeApplied: (event) => document.onEditRangeApplied(event),
      error: (event) => document.onError(event),
      dirty: (event) => save.setDirty(event.dirty),
      saveStart: () => save.onStart(),
      saveProgress: (event) => save.onProgress(event),
      saveStage: () => save.onReindex(),
      saved: (event) => save.onSaved(event),
      saveError: (event) => save.onError(event),
      searchCount: (event) => results.onCount(event),
      searchProgress: (event) => results.onProgress(event),
      searchDone: (event) => results.onDone(event),
      hitsRange: (event) => results.onHitsRange(event),
      hitNav: (event) => results.onHitNav(event),
      nextMatch: (event) => nextMatch.onAnswer(event),
      copied: (event) => clipboard.onCopied(event),
      replaceProgress: (event) => replace.onProgress(event),
      replaceDone: (event) => replace.onDone(event),
      replaceError: (event) => replace.onError(event),
      replaceCancelled: () => replace.onCancelled(),
      openGoto: () => goto.open(),
    };
  }

  receive(event: HostEvent): void {
    routeHostEvent(this.handlers, event);
  }
}

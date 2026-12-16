---
name: webview
description: Use when touching src/webview/** or its CSS: virtual scroll, the compressed scrollbar, rendering rows, the caret and selection, keyboard and pointer handling, the search, replace and go-to-line bars, syntax highlighting, or the messages the webview sends and receives. Trigger words: "webview", "scroll", "scrollbar", "render", "row", "caret", "selection", "cursor", "drag", "keyboard", "shortcut", "search bar", "replace bar", "go to line", "highlight", "hljs", "anchor", "line cache", "main.ts", "media/main.js".
---

# The webview: a window of lines over a file of any size

The webview draws only the lines around its viewport; the file, the index
and the search hits stay on the host (ADR 0009). It is TypeScript with no
framework, bundled by esbuild into `media/main.js` and `media/main.css`
(`tools/build-webview.mjs`, ADR 0010); highlight.js is bundled apart into
`media/highlight.min.js` (`tools/bundle-highlight.mjs`) and loaded by the page
with the CSP nonce (`security` skill).

## Layers (its own hexagon, `architecture` skill)

```
src/webview/
├─ domain/        Pure state and arithmetic: ScrollGeometry (compressed
│                 scrollbar), Frame (which lines a frame draws, and where),
│                 ViewAnchors, LineCache, HitWindow, SearchState, Caret,
│                 Carets, caret-moves, edit-plan, multi-edit, next-match,
│                 goto-input, line-html (CSV/TSV/PSV cells), word-bounds,
│                 shortcuts, format-numbers, RequestIds
├─ application/   Editor builds the controllers around one EditorState:
│                 Scroll, Caret, Drag, Edit (EditSender, MultiCaretEdit),
│                 NextMatch, Save, Search, SearchResults, Replace, Goto,
│                 Keyboard, NavigationKeys; LineLoader and
│                 HitLoader ask the host; Renderer draws a frame;
│                 DocumentEvents and host-events route what the host posts;
│                 FileProgress (the bar under the toolbar);
│                 LineHighlighter; ports/ (HostPort, Scheduler, Viewport and
│                 one view port per bar)
├─ adapters/      VsCodeHost (acquireVsCodeApi), BrowserScheduler (timers,
│                 requestAnimationFrame), HljsHighlighter (window.hljs)
├─ ui/            Page (the views, and the page's events wired to the
│                 editor), ViewportView, RowsView, TextGrid, CaretOverlay,
│                 StatusBar, ProgressBar, MiniBar, SearchBar, ReplaceBar,
│                 GotoBar, PointerLocator, bind-keys, bind-pointer, styles/
└─ main.ts        The composition root: config, adapters, Page, Editor
```

The page markup is `src/protocol/page-markup.ts`, written by the host in the
user's language; the views find their elements by id (`ui/dom.ts`). Messages
are typed in `src/protocol/` (`WebviewRequest` out, `HostEvent` in).

## Invariants

- **One render per frame**: changes ask `Renderer` for a frame through the
  `Scheduler` (`nextFrame`); never DOM work in a synchronous loop.
- **Virtual scroll**: only `Frame`'s window, the visible lines plus
  `maximus.bufferLines` above and below, is in the DOM (`RowsView.draw`).
  The rows keep the widest width drawn (a line still loading draws as "…")
  and are cut at the end of the scroll range (`ScrollGeometry.spacerPx`):
  the scrollbars never change length under a dragged thumb. The line at
  the top of the viewport is `state.firstVisible`; `visibleStart`, the
  first row drawn, is up to `bufferLines` above it, fewer at the start of
  the file. What the user sees (the caret's reveal, Ctrl+D, the arrow
  step) goes by `firstVisible`.
- **Compressed scrollbar**: past 30 million pixels the spacer is compressed
  and one pixel of scrollTop spans several lines. Every scrollTop ↔ virtual
  conversion goes through `ScrollGeometry.virtualTop` and `realTop`; the
  bottom is detected with `endSnapPx()`, never a constant.
- **Anchors** (`ViewAnchors`): `anchorLine` centers a line (a jump, a hit),
  `topAnchorLine` pins the first line (a scrollbar arrow step, until the
  next free scroll); a frame takes its first line from them, not from
  scrollTop. `programmaticScroll` tells our own scroll (keeps the anchor)
  from the user's (releases it).
- **Scrollbar arrow step**: a small user scroll (under 60 px, no wheel or key
  within 80 ms) moves exactly one virtual line through `realTop`, except at
  the top or the bottom of the range, where the first or the last line
  shows.
- **Line cache** (`LineCache`): a window of about 2000 lines, pruned at each
  render and after a save, every caret's line kept so an edit never waits
  for its text.
- **Hits**: the webview never holds them all. `HitLoader` asks
  `queryHitsRange` for the drawn lines (60 ms debounce); navigation is
  `queryHitNav` (`next`, `prev`, `first`, `last`, `index`).
- **Late answers are dropped**: each request takes an id from `RequestIds`;
  a line answer counts only for a request still pending, made since the
  last renumbering (`ViewSync.epoch`), and never overwrites a line edited
  here since (`ViewSync.guard`). An accepted answer carries the line count.
- **Revisions** (`ViewSync`): edits are shown at once and sent with the
  revision and the text they were made on. When the host reports a change
  the webview did not make, or refuses an edit, `ViewReload` drops the
  loaded lines and asks again; the line count and caret of a host event are
  taken only when the host has seen every edit sent (`sawAll`). A range
  edit whose end lines are not loaded waits for its answer, keys swallowed
  meanwhile (`rangeReplyWanted`).
- **Search field**: searches after a 250 ms pause in typing, at once on Enter.
- **Keys of a bar's field**: Enter and Escape act on that bar only
  (`bindFieldKeys` stops them), never on the text behind it. VS Code gets
  every key the page gets: Ctrl+G is bound to `maximus.goToLine` while a
  Maximus editor is active, which posts `openGoto`; a second opening keeps
  what was typed (ADR 0021).
- **Progress bars** show what the host sends, at each 0.1 %, without
  animation (ADR 0020). `FileProgress` drives the bar under the toolbar
  for the index and the save: "Done" stays 0.6 s; a save shows the bar only
  once it lasts 0.3 s, so a quick save never moves the text.
- **Highlighting** is per line (`LineHighlighter`), never the whole file; a
  language highlight.js lacks falls back to escaped text.
- **Caret and selection** (`Caret`): a head and an anchor, two positions
  whatever the selection's size. `Carets` holds the primary caret
  (`EditorState.caret`, the one the view follows) and those Ctrl+D added;
  carets that meet after a move or an edit merge. A click, a jump, Select
  All, a double click, Escape, a reload or an undo leave the primary one
  alone. `CaretOverlay` draws, for every caret, its bar and at most one
  `.sel-line` per visible line, rebuilt each frame. No contenteditable, no
  per-character state.
- **Ctrl+D** (`NextMatchController`): a lone empty caret takes its word,
  and the next presses match whole words with their case (`wordSearch`);
  otherwise the search bar's case and whole word toggles apply, never its
  regex. The text is the primary selection's; the search starts after the
  caret added last, wraps, and stops before the primary one. Cached lines
  first (`next-match.ts`); at the first line that is not, `findNext` asks
  the host, whose answer counts only while the carets, `rev` and
  `editsSent` are unchanged. Keys then type at every caret
  (`MultiCaretEdit`), sent from the bottom up, one line edit per one line
  change; a missing line drops the key and loads it.
- **Ctrl+L** (`CaretController.selectLines`, `expandLineSelection`): VS
  Code's Expand Line Selection. Each caret selects from the start of its
  first line to the start of the line after its last, or to the end of the
  file, so each press adds a line. Selections that only touch stay apart,
  as in VS Code (`Carets.merge`).
- **Clipboard** (`ClipboardController`, `bind-clipboard.ts`): the page's
  `copy`, `cut` and `paste` events on `document`. VS Code turns Ctrl+C/X/V
  and its Edit menu into `execCommand` in the webview, whose events target
  `body`, not the viewport; a field keeps the browser's own. VS Code's rules
  (`copy-plan.ts`, `paste-plan.ts`): a caret selecting nothing copies or
  cuts its whole line, a line so copied is pasted above the caret's line,
  a copy of as many pieces or lines as carets gives one to each, and
  `vscode-editor-data` carries that both ways. Lines the cache lacks are
  copied by the host (`copy`, answered by `copied`), which writes the
  clipboard; a cut then deletes only while `state.moment()` is unchanged.
  4 MiB at most; text past the mark of a line cut at 64 KiB is refused.
- **Geometry**: the character width is measured once with an inline-block
  probe outside the flex row, the line height on a probe row (`TextGrid`).
  `PointerLocator` reads the `data-line` of the drawn row under the pointer,
  never `y / lineHeight`, which drifts over thousands of lines. It counts
  columns from the left edge of `#rendered`, never the viewport's: the rows
  and the caret scroll sideways with the text.
- **Clicks are counted on `mousedown`** (`detail`, at the system's
  double-click speed), never with `click` or `dblclick`: every frame
  rebuilds the rows, and Chromium sends no click once the element pressed is
  gone before the release. Layout tests press through `userEvent` with a
  `delay`, as a hand does; a synthetic `dblclick` proves nothing.
- **Drag selection** scrolls exactly one line every 50 ms once the pointer
  leaves the viewport.
- **Replace All lock**: editing is refused and the banner shown from the
  first progress message of a confirmed Replace All; one asked for while
  the file indexes runs once the index is ready (`ReplaceController`).
- **Counted again**: a `searchDone` that comes while no search runs is the
  host counting again after a save or a reload: the view and the current
  hit stay, only the count changes (`SearchResults`).
- **Tab stops**: the rows draw a tab to the next multiple of
  `editor.tabSize` (CSS `tab-size`, from `WebviewConfig.tabSize`), and
  `TabStops` gives the caret, the selections and the pointer the same
  cells. A TSV separator stays a tab, its arrow drawn by the styles.
- **Tab and Shift+Tab** (`LineIndent`, `indent-lines.ts`): Tab over a
  selection of several lines, and Shift+Tab, move every line the carets
  touch by a tab stop, as in VS Code. Lines that move together go as one
  `editRange`, a lone line as one `edit`; a line cut at 64 KiB is left
  alone, and a block of more than 1,000 lines too.

## Words

Every visible word comes from `context.text`, the `WebviewText` table the
host translates (`i18n` skill), filled with `formatText`; numbers through
`toLocaleString()`. A literal word in `textContent`, `title` or
`placeholder` fails the hard-coded text gate. A new bar or state with its own
text needs a layout case (`testing` skill, *Layout cases*).

## Anti-patterns

- ❌ A whole-file array, or every hit, in the webview.
- ❌ `viewport.scrollTop = virtualPx`: convert with `realTop`.
- ❌ `setTimeout(render, 0)` loops, or heavy work in a `scroll` listener.
- ❌ `innerHTML` with text that was not escaped. ESLint blocks every
  assignment; `ui/line-content.ts` holds the one allowed, highlighter output
  whose text is escaped.
- ❌ Measuring `charWidth` on `.content` (flex-stretched).

## Tests

`domain` and `application` are unit-tested with fakes
(`application/__tests__/`: `fake-ports`, `fake-views`, `FakeScheduler`,
`editor-harness`) under the 80/20 coverage gate; the `ui` layer is checked
by the layout suite and by hand in VS Code.

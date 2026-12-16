---
applyTo: "src/webview/**"
description: "Webview rules (TypeScript, no framework, virtual scroll)"
---

# Webview (TypeScript, no framework)

## Context
Code that runs in the VS Code webview iframe: its own hexagon (`domain` ←
`application` ← `adapters`, `ui`), wired by `src/webview/main.ts` and bundled
by esbuild into `media/main.js` and `media/main.css`. Details in the
`webview` skill.

## Rules
- **One render per frame**, through the `Scheduler`'s `nextFrame`. No DOM
  work in a synchronous loop.
- **Virtual scroll**: only `Frame`'s window (visible lines plus
  `bufferLines`) is in the DOM. Never every line of the file. The rows keep
  the widest width drawn and stop at the end of the scroll range: the
  scrollbars never change length under a dragged thumb. What the user sees
  goes by `state.firstVisible`, the line at the top of the viewport, never
  by `visibleStart` plus the buffer.
- **Hits**: never all of them. `HitLoader` asks `queryHitsRange` for the
  drawn lines (60 ms debounce); navigation is `queryHitNav`
  (`next`, `prev`, `first`, `last`, `index`).
- **Compressed scrollbar** past 30 million pixels: every scrollTop ↔ virtual
  conversion goes through `ScrollGeometry.virtualTop` / `realTop`; the
  bottom is `endSnapPx()`, never a constant.
- **Anchors** (`ViewAnchors`): `anchorLine` centers a line, `topAnchorLine`
  pins the first one; `programmaticScroll` tells our scroll from the user's.
- **Line cache** (`LineCache`): about 2000 lines, pruned each render and
  after a save, every caret's line kept.
- Search field: 250 ms typing pause, Enter at once.
- Highlighting per line only (`LineHighlighter`).
- **Caret and selection**: a head and an anchor (`Caret`); `Carets` holds the
  primary one and those Ctrl+D added, merged when they meet; a click, a
  jump, Select All, a double click, Escape, a reload or an undo keep the
  primary alone. `CaretOverlay` draws each caret's bar and at most one
  `.sel-line` per visible line. No contenteditable, no per-character state.
- **Ctrl+D** (`NextMatchController`): cached lines first, then `findNext`
  from the first line not cached; an answer counts only while the carets,
  `rev` and `editsSent` are unchanged. Keys type at every caret, bottom up
  (`MultiCaretEdit`).
- **Ctrl+L** (`expandLineSelection`): every caret takes its lines whole,
  line break included, as VS Code's Expand Line Selection.
- **Clipboard** (`ClipboardController`): `copy`, `cut` and `paste` events on
  `document` (VS Code's commands arrive as `execCommand`, aimed at `body`);
  fields keep the browser's own. VS Code's rules and `vscode-editor-data`;
  lines not cached are copied by the host (`copy`, then `copied`), 4 MiB at
  most.
- **Geometry**: character width from an inline-block probe outside the flex
  row, measured once (`TextGrid`); `PointerLocator` reads the row's
  `data-line` under the pointer, never `y / lineHeight`, and counts columns
  from the left edge of `#rendered`, which scrolls sideways with the text.
- Clicks are counted on `mousedown` (`detail`), never with `click` or
  `dblclick`: the rows are rebuilt each frame, and Chromium sends no click
  once the element pressed is gone. Layout tests double-click through
  `userEvent` with a `delay`.
- Drag selection scrolls one line every 50 ms outside the viewport; a small
  user scroll (under 60 px, no recent wheel or key) moves one virtual line,
  except at either end of the range.
- Every request that expects an answer carries an id from `RequestIds`; a
  late answer is dropped.
- Every visible word comes from `context.text` (translated by the host) and
  `formatText`; never a literal word in the DOM (`i18n` skill).

## Anti-patterns
- ❌ Holding every hit or the whole file.
- ❌ `viewport.scrollTop = virtualPx`: convert with `realTop`.
- ❌ `setTimeout(render, 0)` loops; heavy work in a `scroll` listener.
- ❌ `innerHTML` with unescaped text (ESLint blocks it; the one exception is
  highlighter output in `ui/line-content.ts`).
- ❌ Measuring the character width on `.content` (flex-stretched).

## Communication with the extension
- `VsCodeHost` calls `acquireVsCodeApi()` once and posts `webviewReady` when
  the page is wired; messages are typed in `src/protocol/` (`WebviewRequest`
  out, `HostEvent` in) and validated by the host's `WebviewRouter`; an
  unknown or malformed message is ignored.
- **Edit revisions** (`ViewSync`, ADR 0014): a keystroke is shown at once
  and sent with the revision and what the webview had on the edited lines
  (`prev` for `edit`, `expectFrom` / `expectTo` for `editRange`). Events
  carry `rev` and `seen`; their line count and caret describe the view only
  when the host has seen every edit sent (`sawAll`). An `editRangeApplied`
  with `undone` means: drop what was assumed and reload (`ViewReload`),
  never patch the cache by hand.
- **Truncated lines**: a line longer than 64 KB arrives cut and cannot be
  edited in place (the host refuses, the view reloads); it can only be
  replaced or deleted as a whole.
- **Replace All locks editing** from the first `replaceProgress` until
  `replaceDone`, `replaceError` or `replaceCancelled`; search and scrolling
  stay available.
- Go to Line runs in the webview alone: it parses `line` or `line:column`,
  centers the line through an anchor, then places the caret without
  scrolling again. VS Code gets every key too: `maximus.goToLine` holds
  Ctrl+G while a Maximus editor is active and posts `openGoto` (ADR 0021).
- Enter and Escape in a bar's field act on that bar only (`bindFieldKeys`
  stops them): the page's key handler never sees them.

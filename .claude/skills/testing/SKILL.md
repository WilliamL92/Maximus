---
name: testing
description: Use when writing or changing tests, deciding what deserves a test, adding a fake, or when the coverage gate or the layout suite fails: the 80/20 testing policy. Trigger words: "test", "vitest", "coverage", "80/20", "mock", "fake", "stub", "fixture", "regression", "flaky", "layout case", "overflow", "text fits", "Chromium", "Playwright".
---

# Testing: the 80/20 policy

Decision record: `docs/adr/0004-testing-80-20.md`. The smallest suite that
catches the bugs that matter: the tests on the critical paths, by behaviour.

## Critical paths, always covered

1. **Virtual line arithmetic**: `virtualToOrig`, `applyToVirtualRange`,
   `replaceVirtualRange` with patches, deletions and insertions together.
2. **Saving**: the choice between in place, patch and rebuild
   (`SaveDocument`), the byte plan (`planned-edit.ts`, `save-items.ts`),
   `patchSparseIndex` with lines added and removed, a file changed on disk
   refused (`DiskCheck`), and a failed save keeping the edits and the file
   readable.
3. **Undo, redo and revisions**: `EditLine` and `EditRange` put back
   exactly the text shown before; an edit of another revision, or made on
   other text, is refused and the webview resynchronised; the order of
   edits survives a save (`TaskQueue`, `UndoLog`, `HistorySync`).
4. **Message validation**: every field bound of `parse-request.ts`, and the
   router dropping or refusing a bad message.
5. **Search**: matchers (literal, whole word, regex, invalid regex),
   replacement templates (`$&`, `$1`, `$<name>`, `$$`), hit storage and
   navigation, a cancelled search posting nothing.
6. **Replace All**: refused with unsaved edits, confirmed for both message
   kinds, the file released only for the rename, a failure reported and
   the file reopened.
7. **The webview's arithmetic**: the compressed scroll mapping, caret and
   selection moves, the line cache window (`webview` skill).
8. **The words**: every key in six languages, no dash, nothing hard-coded
   (`i18n` skill), and every bar fits (layout cases, below).

## The gate

`vitest run --coverage` (in `npm run check`) enforces, on `src/domain`,
`src/application`, `src/webview/domain` and `src/webview/application`: **80 %
statements, lines and functions, 70 % branches**. Ports are left out (they
declare interfaces). Adapters and the DOM are checked by contract tests, the
layout suite, the bench (`performance` skill) and a pass in VS Code.

## How to write one

- **Through the public surface**: a domain function, a use case's
  `execute`, `WebviewRouter.dispatch`.
- **One behaviour per `it`**, named as a sentence ("refuses while edits are
  unsaved").
- **Fakes, not mocks**: `src/application/__tests__/fakes.ts` has
  `openSession(lines)` (a session over an in-memory file, its posted events
  recorded), a fake editor history and a `translator` that fills `{0}` like
  `vscode.l10n.t`; `fake-ports.ts` the engines, writer and probe;
  `wired-session.ts` wires every use case and the router the way
  `composition/` does, over those fakes.
- **Deterministic**: inject the `Clock`, use `vi.useFakeTimers()` for the
  handshake timeout, never sleep.
- Tests live in a `__tests__` folder next to the code, at most 150 lines a
  file like any source.

## Layout cases

The `layout` project (`npm run test:layout`, the last step of
`npm run check`) runs `src/**/*.layout.test.ts` in a real Chromium
(Playwright) at 640×360, the smallest editor ADR 0013 promises, its
scrollbars shown as in VS Code, once per language:

- `src/test/layout/setup.ts` loads the webview's CSS, gives every
  `--vscode-*` variable it reads an opaque stand-in, sets the editor font to
  Courier New (Liberation Mono, same metrics, on Linux CI) and adds a CJK
  metrics font so Japanese and Chinese measure 1 em a character everywhere.
- `src/test/layout/scene.ts`: `showEditor(language)` writes the page markup
  in that language's words and runs the webview's real `Page` and `Editor`;
  a case drives it with `receive(...hostEvents)`, controller calls
  (`editor.search.open(true)`, `editor.goto.showHint()`), `type(fieldId,
  value)` and `posted(type)` for the request ids to answer.
- `overflowsNow(language, words)` waits for the frame to settle, fails when
  one of `words` is not on screen (a bar left closed), then lists every text
  cut by a clipping ancestor, spilling out of its box or off the window, and
  every placeholder wider than its field (`overflow.ts`, `controls.ts`,
  checked themselves by `detector.layout.test.ts`).
- Cases live in `src/webview/ui/__tests__/`: `toolbar.layout.test.ts`
  (indexing, open file, modified, saving, reindexing, saved, errors) and
  `search.layout.test.ts` (search, count, hit position, no results, replace
  row, confirmation, lock banner, replace progress, go to line and its
  hints). `pointer.layout.test.ts` uses the same Chromium for the pointer: a
  click puts the caret on the character under it, the view scrolled
  sideways or not, and a press on the horizontal scrollbar leaves it alone.
  `scroll.layout.test.ts` scrolls a file of 200 million lines to its end
  while its lines load: the view keeps its size, its scroll range and its
  sideways position, and the last line ends at the bottom.

A new bar, banner or state with its own text needs its case. Fix the CSS
(wrap, stack), not the detector; shorten a translation only when no layout
can hold it, in that language only.

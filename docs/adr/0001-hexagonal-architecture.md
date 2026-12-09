# 0001: Hexagonal architecture (ports and adapters)

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0001 of the prepaChess repos

## Context

Maximus grew as a handful of large files: a 950-line custom editor provider
that parsed webview messages, ran searches, saved files and rendered HTML; a
2,000-line webview script mixing the virtual scroll arithmetic, the DOM, the
search bar and the message protocol. The rules that keep a 100 GB file usable
(the sparse index, the edit overlay, the save strategies) could only be tested
by opening VS Code.

## Decision

Two hexagons, one per process, and a shared kernel between them:

- **`src/protocol/`**: the message types the host and the webview exchange,
  the webview's English words, the page markup, HTML escaping. Pure; both
  sides may import it.
- **Extension host** (Node):
  - `src/domain/`: the sparse line index, the edit overlay and its virtual
    line arithmetic, hit storage, matchers, save planning, progress gates.
    No IO, no `vscode`, no `node:` module.
  - `src/application/`: the ports (`LineReader`, `IndexBuilder`,
    `SearchEngine`, `OverlayWriter`…), the per-file `DocumentSession`, one
    use case class per user action, and `WebviewRouter`, the validated
    boundary for every webview message.
  - `src/adapters/`: `fs/` (reads, saves, streaming rewrites), `workers/`
    (worker threads that index and search), `vscode/` (dialogs, settings,
    translation, the page).
  - `src/composition/` and `src/extension.ts`: the composition root, the
    only place that instantiates adapters.
- **Webview** (browser): `src/webview/domain/` (scroll and selection
  arithmetic), `application/` (state and use cases), `adapters/` (the
  `acquireVsCodeApi` channel, the highlighter), `ui/` (DOM and CSS),
  wired by `src/webview/main.ts`.

`tools/quality` checks the dependency rule (layer table in
`tools/quality/config.mjs`) in `npm run check` and on every edit.

## Consequences

- The index, the overlay, the save planning and the message validation are
  unit tested with in-memory fakes, without VS Code (ADR 0004).
- A worker, a file system call or a VS Code API sits behind a port: tests
  replace it, and the composition root is the one file to read to know what
  runs in production.
- More files, and one indirection per IO call.

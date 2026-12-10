---
name: architecture
description: Use when deciding where code lives, adding a port, an adapter, a use case or a message, or when the architecture gate fails. Trigger words: "architecture", "hexagonal", "layer", "port", "adapter", "use case", "composition root", "where does this go", "import rule", "protocol", "message", "dependency rule".
---

# Architecture: two hexagons and a shared protocol

Decision record: `docs/adr/0001-hexagonal-architecture.md`. Maximus runs in
two processes, and each one is a hexagon of its own:

```
            src/protocol/  (pure, shared: message types, words, markup)
                 ▲                           ▲
  extension host │                           │ webview
  domain ← application ← adapters      domain ← application ← adapters, ui
             ▲                                     ▲
  composition/ + extension.ts             webview/main.ts
```

## The dependency rule (enforced)

`tools/quality/config.mjs` lists the layers; `node tools/quality/check.mjs`
and the post-edit hook fail an import that points outward.

| Layer | Folder | May import |
|-------|--------|-----------|
| protocol | `src/protocol/` | nothing outside itself |
| domain | `src/domain/` | protocol |
| application | `src/application/` | domain, protocol |
| adapters | `src/adapters/` | application, domain, protocol, `vscode`, `node:*` |
| composition | `src/composition/`, `src/extension.ts` | everything |
| webview domain | `src/webview/domain/` | protocol |
| webview application | `src/webview/application/` | webview domain, protocol |
| webview adapters / ui | `src/webview/adapters/`, `src/webview/ui/` | the webview's inner layers, protocol, `highlight.js` (adapters) |
| webview composition | `src/webview/main.ts` | the webview's layers |

The host never imports `src/webview/`, and the webview never imports a host
layer: they meet only through `src/protocol/` and `postMessage`. `domain` and
`application` import no `vscode`, no `node:` module and no `highlight.js`.

## Ports, adapters and the composition root

Host ports (`src/application/ports/`), one per outside need:

| Port | Adapter | What it hides |
|------|---------|---------------|
| `LineReaderFactory` / `LineReader` | `FsLineReaders` / `FsLineReader` | random line reads through the sparse index |
| `IndexBuilder` | `WorkerIndexBuilder` | the parallel line-feed scan |
| `SearchEngine` | `WorkerSearchEngine` | the parallel literal and regex search |
| `ReplaceEngine` | `WorkerReplaceEngine` | Replace All in a worker, the new file's index, the rename |
| `OverlayWriter` | `FsOverlayWriter` | in-place save, binary rewrite, Save As |
| `FileProbe` | `FsFileProbe` | the file's size, date and sample digest (its identity) |
| `BackupStore`, `TempSweeper` | `FsBackupStore`, `FsTempSweeper` | hot-exit backups, leftovers of an interrupted save |
| `ReplaceConfirmation`, `SaveCommand`, `Settings`, `Translator` | `VscodeHostServices.ts` | VS Code dialogs, commands, settings, `l10n` |
| `WebviewChannel` | `VscodeWebviewChannel` | `webview.postMessage` |
| `EditHistory` | `MaximusDocument` | VS Code's undo stack |
| `Clock` | `host-ports.ts` | the time, injected so tests need no timer |

`src/composition/host-ports.ts` builds the real adapters,
`document-use-cases.ts` the use cases of one document, and
`MaximusEditorProvider` wires a webview panel to them: it renders the page,
answers the `webviewReady` handshake and hands every other message to
`WebviewRouter`.

## Where new code goes

- **A rule about lines, bytes, hits or edits** (no IO): `src/domain/`, with
  a test.
- **A user action**: a use case class in `src/application/use-cases/`, its
  message in `src/protocol/` (both `WebviewRequest` and `HostEvent` as
  needed), its validation in `router/parse-request.ts` and its entry in
  `WebviewRouter`.
- **A new outside need**: a port in `application/ports/`, an adapter class in
  `adapters/<technology>/`, wired in `composition/host-ports.ts`.
- **Webview behaviour**: the same split inside `src/webview/` (`webview`
  skill).
- **A word the user reads**: the catalogues (`i18n` skill), never inline.

## Concerns that span layers

- **The protocol is a contract between two builds of the same version**: the
  host and the webview ship together, so a message may change shape freely,
  in one commit, on both sides.
- **Validation lives at the host boundary** (`WebviewRouter`), once per
  message, never in a hot loop (`security` skill).
- **Performance invariants** (ADR 0009) decide which layer may touch what:
  only adapters do IO, only workers scan the file.

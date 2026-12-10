# Agent guide

Rules for every AI agent working in this repo (Claude Code, Copilot, Cursor,
Cody, Aider…). The authoritative guide is [CLAUDE.md](CLAUDE.md): the
engineering standard, the repo rules, the Definition of done and where things
live. Detail is in `.claude/skills/<topic>/SKILL.md`, the reasons in
[`docs/adr/`](docs/adr/README.md). Copilot reads the same rules from
[.github/copilot-instructions.md](.github/copilot-instructions.md) and the
scoped files of `.github/instructions/`.

## TL;DR

This is a VS Code extension that opens 100+ GB text files. **Performance is
the product** (ADR 0009):

1. **No O(file size) work on the extension host's main thread.** Indexing,
   search and Replace All run in `worker_threads` (`src/adapters/workers/`).
2. **No whole-file allocation.** `SparseLineIndex` keeps one offset per
   `indexEveryNLines` lines, `EditOverlay` only edited lines, the webview only
   the lines around its viewport.
3. **`HitStore`, never `Hit[]`**: typed arrays, 10 bytes a hit; the webview
   asks `queryHitsRange` for its visible lines only.
4. **Transferable typed arrays** between workers and the host.
5. **Throttled progress**: per mille or 80 ms.
6. **Saves touch what changed**: in place when byte lengths hold, otherwise a
   binary rewrite (16 MB ping-pong buffers, no decoding) into a temporary
   file renamed over the original; the index is patched
   (`patchSparseIndex`, lines added and removed included), not rebuilt.
   Every change to a document goes through its queue, and every handle on
   the file is released before the rename (Windows).
7. **Compressed scrollbar** above 30 million pixels: all scroll arithmetic
   goes through the webview domain's mapping.
8. **Security**: CSP nonce from `crypto.randomBytes`; temporary files
   `<file>.maximus-tmp-<ts>-<random>` opened with `'wx'`, owner only, given
   the file's mode and owner, removed on error; every webview message
   validated by `WebviewRouter`; errors to the webview through
   `safeErrorMessage`; user regexes only in workers; a file another program
   rewrote since it was indexed is never written over (`security` skill).
9. **Edits name their text**: an edit carries the revision and the text it
   was made on, and the host refuses any other (ADR 0014).

And the engineering standard: hexagonal layers checked by `tools/quality`,
classes behind ports, at most 150 lines a file, comments only for a why, no
dead code, 80/20 coverage on domain and application, every visible word in
six languages, no dash as punctuation in text users read, text that fits at
640×360.

## Workflow

```bash
npm ci
npm run check                 # the Definition of done
npm run compile               # out/ (host + workers) and media/ (webview)
npx vsce package              # a local .vsix, nothing published
code --install-extension maximus-<version>.vsix --force   # then reload the window
node tools/bench/bench.mjs out <copy of a big file>       # after touching a hot path
```

**Never push to `master` to try something, and never run `vsce publish`**:
every push to `master` publishes to the Marketplace
([`.github/workflows/release.yml`](.github/workflows/release.yml): gates,
patch bump, changelog promotion, publish, GitHub Release). Work on a branch.

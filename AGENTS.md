# Agent guide

This file is a generic mirror of the project rules for non-Copilot AI agents
(Claude Code, Cursor, Cody, Aider, etc.). The full and authoritative source
is [.github/copilot-instructions.md](.github/copilot-instructions.md).

## TL;DR

This is a VS Code extension that opens 100+ GB text files. **Performance is
the product.** Every change must respect:

1. **No O(file_size) work on the main thread, ever.** Use streaming, sparse
   indices, and `worker_threads`.
2. **No full-file allocations in RAM.** The `SparseLineIndex` stores only
   one offset per 1000 lines; the `EditOverlay` stores only edited lines;
   the webview caches only visible lines.
3. **HitStore, not Hit[].** Search results live in compact typed arrays
   (10 bytes/hit). The webview queries `queryHitsRange` for its visible
   window only.
4. **Transferable typed arrays** for worker ↔ main IPC. Reuse buffers.
5. **Throttle UI progress** to per-mille or 80 ms.
6. **Save in-place when possible** (`pwrite` if bytes-equivalent), fall
   back to surgical binary rewrite (16 MB buffers, ping-pong I/O
   pipeline, no UTF-8 decode of unchanged regions) into a temporary file
   renamed over the original. After a rewrite, patch the sparse index
   incrementally via `patchSparseIndex` (line insertions and deletions
   included) instead of a full rebuild. Every change to a document goes
   through its FIFO queue; every handle on the file is released before
   the rename (Windows).
7. **Virtual scrollbar is compressed** above 30 Mpx. All scroll math goes
   through `virtualScrollTop()` / `realScrollTopFromVirtual()`. Bottom
   detection uses `endSnapPx()`, not a constant.
8. **Security**: CSP nonce from `crypto.randomBytes` (never `Math.random`);
   tmp files use `<file>.maximus-tmp-<ts>-<random>` opened with `'wx'`
   (`O_EXCL`) and cleaned up on error; every webview message is type/range
   /size validated at the dispatch boundary; errors forwarded to the
   webview go through `safeErrorMessage` (first line of `e.message`, no
   stack trace); user regexes only run in worker threads; a file that
   another program rewrote since it was indexed is never overwritten.
   Full rules in
   [.github/copilot-instructions.md § Security](.github/copilot-instructions.md).

## Where things live

- `src/extension.ts` — entry point.
- `src/customEditor.ts` — main provider, message dispatch.
- `src/lineIndex.ts` — sparse index data structure (anchors) +
  `patchSparseIndex`.
- `src/parallelIndex.ts`, `src/indexWorker.ts` — parallel indexing.
- `src/parallelSearch.ts`, `src/searchWorker.ts` — parallel search.
- `src/replaceAll.ts`, `src/replaceWorker.ts` — Replace All in a worker.
- `src/hitStore.ts` — compact hit storage.
- `src/editOverlay.ts` — edits + save (in-place + surgical rewrite).
- `src/atomicFile.ts`, `src/safeRename.ts` — temporary file + atomic
  rename (Windows retries, permissions, cleanup).
- `src/fileIdentity.ts` — detects a file rewritten by another program.
- `src/fileReader.ts` — random line reads via the index.
- `src/byteScan.ts`, `src/lineRangeSet.ts`, `src/parallelism.ts`,
  `src/search.ts` — shared helpers (byte scanning, line ranges,
  cancellation / worker count, pattern semantics).
- `media/main.js` — webview: virtual scroll, search bar, edit overlay.
- `media/main.css` — styles.

## Workflow

Local dev / smoke test:

```bash
npm run compile             # tsc → out/
# bench in /tmp/bench-*.js if you touched a hot path
npx --yes @vscode/vsce package   # vsce 4.x needs Node >= 22
code --install-extension maximus-<version>.vsix --force
# reload VS Code window
```

Release: bump `version` in `package.json` → commit → push to `master`.
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) packages the
`.vsix`, publishes it to the VS Code Marketplace (`maximus1.maximus`), tags
`v<version>` and creates a GitHub Release. The job is idempotent: if the
tag already exists, the run skips the publish step. Marketplace auth uses
the `VSCE_PAT` GitHub repo secret (Azure DevOps PAT, scope `Marketplace >
Manage`, all accessible orgs). The workflow runs on Node 24 with a pinned
vsce version (`VSCE_VERSION` in the workflow file).

Dependencies: `@types/vscode` is pinned to the minor of `engines.vscode`
(`~1.85.0`) so the compiler rejects any API the oldest supported VS Code
does not have — bump both together, never the types alone.

## Hard rules

See [.github/copilot-instructions.md](.github/copilot-instructions.md) for
the full list, anti-patterns, review checklist, and bench targets.

The scoped rule files in `.github/instructions/` apply automatically to
matching paths in Copilot; for other agents, read them when working on the
matching files:

- [.github/instructions/backend.instructions.md](.github/instructions/backend.instructions.md) — `src/**/*.ts`
- [.github/instructions/webview.instructions.md](.github/instructions/webview.instructions.md) — `media/**`
- [.github/instructions/workers.instructions.md](.github/instructions/workers.instructions.md) — `src/{searchWorker,indexWorker}.ts`

---
applyTo: "src/{domain,application,adapters,composition,protocol}/**/*.ts,src/extension.ts"
description: "Extension host rules (Node, worker_threads, the host's hexagon)"
---

# Extension host (TypeScript, Node 18+)

## Context
Code that runs in VS Code's extension host process, bundled by esbuild into
`out/extension.js` (ADR 0010). Layers: `domain` (pure rules) ←
`application` (ports, `DocumentSession`, one use case class per action,
`WebviewRouter`) ← `adapters` (`fs/`, `workers/`, `vscode/`), wired by
`composition/` and `extension.ts` (`architecture` skill). Any expensive
operation is delegated to `worker_threads` or bounded by streamed chunks.

## Rules
- **No `*Sync`** filesystem call on the main thread.
- **No read of a whole file**: `FileHandle.read` loops with a bounded,
  reused buffer.
- To traverse the file, go through `SparseLineIndex` for boundaries aligned
  on line starts (`domain/index/worker-plan.ts`). Do not re-scan to align.
- Workers: only through the provider's `WorkerPool` (`pool.run(jobs,
  handler, abort)`), whose threads run `out/pool-worker.js` (bundled next
  to `extension.js`). A run settles once every job has posted its last
  message, after closing its files; an abort or a failure raises the run's
  stop cell and terminates a thread that ignores it for 250 ms (ADR 0016).
- Worker → host messages carry typed arrays as **transferables**; allocate a
  fresh buffer for the next batch.
- Progress: a new per mille (`PermilleGate`) before posting to the
  webview, never a timer; workers may report every chunk (ADR 0020).
- No JS regex over large volumes on the main thread: it runs in the search
  worker (`adapters/workers/RegexScanner.ts`).
- `Buffer.indexOf(needle)` over any byte-by-byte JS loop.
- A search keeps counts, never hits: `HitCounts`, a total per index block,
  and `SearchEngine.pick` reads the hits again where they are asked for;
  navigate with `navigateHits` (ADR 0019).
- **One queue per document**: edits, undo, redo, save, Save As, revert and
  Replace All run in the session's `TaskQueue`, in order; never run one
  beside it. A rename happens only between `FileAccess.release` and
  `reacquire` (every handle on the file closed: Windows).
- Save: `FsOverlayWriter` writes in place (`in-place-save.ts`) when every
  edit keeps its byte length, otherwise a binary rewrite (`EditedCopy`,
  ping-pong 16 MB buffers, no decoding) into a temporary file renamed over
  the file; where the file system clones, into a clone from the first edit
  on (`clone-temp.ts`, ADR 0018). Then patch the index with `patchSparseIndex` (lines added and
  removed included) instead of rebuilding it.
- **Edits name their text**: an `edit` or `editRange` carries the revision
  and the text it was made on (`EditReplies.admit`); bump the revision
  (`session.rev`) whenever lines change under the webview.
- Application code reaches VS Code, the file system and workers only through
  its ports (`application/ports/`); visible words through the `Translator`
  port (`i18n` skill).

## Anti-patterns
- ❌ `postMessage(hits)` with millions of entries: serialization explodes.
- ❌ `Buffer.concat([a, b])` in a hot loop when a small carry would do.
- ❌ `Promise.all(workers)` without abort propagation: zombie workers.
- ❌ A use case importing `vscode` or `node:fs`: it takes a port.

## Security
- **Temporary files**: `tempPathFor(file)` gives
  `<file>.maximus-tmp-<Date.now()>-<crypto hex>`; `createTemp` opens it with
  `'wx'` (fails on a planted file or link), owner only, gives it the file's
  mode and owner before the rename and `unlink`s it on every error path. A
  symbolic link is written through (`resolveWriteTarget`).
- **A file rewritten by another program** is never written over
  (`DiskCheck`, `FileProbe.identify`).
- **Webview messages**: `WebviewRouter` validates every field once, at the
  boundary (`parse-request.ts`): integers in range, strings capped (edits
  8 MiB, query and replacement 64 KiB). Never inside a per-line loop.
- **Errors to the webview**: through `safeErrorMessage` only (first line, at
  most 500 characters). Never a stack or `String(error)`.
- **CSP nonce**: `crypto.randomBytes`, never `Math.random`.
- **Page template**: every interpolated value is coerced (bounded integers,
  `escapeHtml`, JSON with `<` escaped).

## Tests and bench
- `npm run check` is the Definition of done (vitest with the 80/20 coverage
  gate on `domain` and `application`, `testing` skill).
- A hot-path change is benched against the previous build:
  `node tools/bench/bench.mjs <out-dir> <copy of a big file> [--replace]`
  (`performance` skill).

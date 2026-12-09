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
- **No read of a whole file**: `fd.read` loops or `createReadStream` with a
  bounded buffer.
- To traverse the file, go through `SparseLineIndex` for boundaries aligned
  on line starts (`domain/index/worker-plan.ts`). Do not re-scan to align.
- Workers: `new Worker(join(__dirname, "index-worker.js" | "search-worker.js"))`
  (bundled next to `extension.js`), through `run-workers.ts`, which captures
  `error` and `exit` and terminates every worker on abort.
- Worker → host messages carry typed arrays as **transferables**; allocate a
  fresh buffer for the next batch.
- Progress: the `domain/progress` gates (per mille or 80 ms) before posting
  to the webview; workers may report every chunk.
- No JS regex over large volumes on the main thread: it runs in the search
  worker (`adapters/workers/RegexScanner.ts`).
- `Buffer.indexOf(needle)` over any byte-by-byte JS loop.
- Hits live in `HitStore` (typed arrays, 10 bytes a hit), never a `Hit[]`:
  read through `hitsInRange` and `at`, navigate with `navigateHits`.
- Save: `FsOverlayWriter` tries `saveInPlace` (every edited line keeps its
  byte length) before `rewriteFile` (surgical rewrite, ping-pong 16 MB
  buffers). When no line was added or removed, shift the index with
  `patchSparseIndex` instead of rebuilding it.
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
  `<file>.maximus-tmp-<Date.now()>-<crypto hex>`; open with `'wx'` (fails on a
  planted file or link) and `unlink` it on every error path.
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

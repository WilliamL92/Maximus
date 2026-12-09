---
applyTo: "src/**/*.ts"
description: "Backend rules (Node extension + worker_threads)"
---

# Backend extension (TypeScript / Node)

## Context
Code that runs in VS Code's Extension Host process. Targets Node 18+.
Any expensive operation must be delegated to `worker_threads` or bounded by
streamed chunks.

## Rules
- **No `*Sync`** filesystem calls (`readFileSync`, `statSync`, etc.) on the
  main thread.
- **No `await fs.promises.readFile(path)` without an explicit cap** on a
  potentially huge file. Use `createReadStream` or a `fd.read` loop.
- To traverse the file: go through the `SparseLineIndex` anchors
  (`anchorLines` / `anchorOffsets`, `offsetOfLine`, `lineSpan`) to get
  exact boundaries aligned on line starts. Do not re-scan to align.
- **One queue per document**: everything that changes a document (edit,
  undo/redo, save, revert, Replace All) goes through
  `MaximusDocument.enqueue` / `enqueueEdit`. Never mutate the overlay or
  the index outside of it — a keystroke typed during a save must be
  applied after it, on top of the saved file.
- **Release before rename**: close the reader and stop the running search
  (`releaseFile`) before a file is replaced, reopen afterwards
  (`reacquireFile`). Windows refuses to replace a file that is open
  anywhere.
- Workers: `new Worker(path.join(__dirname, 'xxxWorker.js'))`. Always
  capture `error` and `exit`. On abort, `worker.terminate()` immediately.
- Worker → main messages: use **Transferable** for typed arrays
  (`postMessage(msg, [buf.buffer])`) for zero-copy. Allocate a fresh
  buffer for the next batch.
- Progress: throttle to **per-mille** or **80 ms** on the main side
  before postMessage to the webview. On the worker side, emitting on
  every chunk is fine (the main aggregates and throttles).
- No user-supplied regex on the main thread, ever: it compiles and runs
  in the workers (`searchWorker.ts`, `replaceWorker.ts`). The main thread
  only builds the pattern source (`search.ts:matcherSource`).
- `Buffer.indexOf(needle)` (memmem SIMD) > any byte-by-byte JS loop to
  find a needle; to count `\n` or lower-case a chunk use
  [byteScan.ts](../../src/byteScan.ts).
- HitStore: store, not a `Hit[]`. Read via `hitsInRange / at /
  firstAtOrAfter / lastAtOrBefore`.
- Save: `EditOverlay.save()` tries the in-place path first (pwrite,
  bytes-equivalent edits), then the rewrite, which uses a ping-pong I/O
  pipeline (next read started before awaiting current write) on two 16 MB
  reusable buffers. When `save()` returns `shifts !== null`, patch the
  sparse index in O(anchors) via `patchSparseIndex` rather than rebuild
  (insertions and deletions included); rebuild only if it returns
  `false`.
- Before a save, `checkDiskBeforeSave` compares the file with the
  `FileIdentity` taken when it was indexed. Refresh that identity
  (`refreshIdentity`) after every write of ours.
- The pre-rename flush is opt-in (`maximus.durableSave` → `durable`
  option of `save()` / `replaceAllInFile()`); do not add a `sync()` on
  the default path.

## Anti-patterns
- ❌ `JSON.stringify(hits)` or `postMessage(hits)` with hits = millions
  of entries — explodes serialization cost.
- ❌ `Buffer.concat([a, b])` in a hot loop when a small carry across two
  buffers would do.
- ❌ `Promise.all(allWorkers)` without abort propagation → zombie workers.
- ❌ Blocking on a useless `await` in a loop that could run in parallel.

## Security
- **Tmp files**: use [atomicFile.ts](../../src/atomicFile.ts)
  (`resolveWriteTarget` → `createTmp` → `commitTmp` / `discardTmp`). It
  builds `<file>.maximus-tmp-<Date.now()>-<crypto.randomBytes(8).hex>`,
  opens it with `'wx'` (`O_EXCL`) so a pre-existing symlink/file fails
  the open, gives it the permission bits of the file it replaces, and
  removes it on every error path. Never use predictable names
  (`<file>.tmp`, `<file>.tmp-<ts>` alone), never write to something that
  is not a regular file.
- **Webview message dispatch**: every `case` in `onMessage` validates
  `msg` fields at the boundary — `Number.isInteger` for indices,
  `typeof === 'string'` + length cap for strings. Edits ≤ 8 MiB,
  query/replacement ≤ 64 KiB, ≤ 65 536 lines per `requestLines`.
  **Validation runs once per message** (cheap, never inside a per-line
  loop). An edit must also carry the current `rev`: a stale one is
  dropped and the webview resynced (`admitEdit`).
- **Errors → webview**: route every forwarded error through
  `safeErrorMessage(e)` (first line of `e.message`, ≤ 500 chars). Never
  postMessage an `err.stack` or full `String(err)`.
- **CSP nonce**: `crypto.randomBytes(>=16)`. **Never** `Math.random`.
- **Template interpolation**: any `${x}` in the HTML template is coerced
  (integers via `Number`/bounded `Math.floor`, strings via `escapeHtml`,
  JSON via `JSON.stringify`).

## Tests / bench
No test framework installed for now. To validate a hot-path change:
1. `npm run compile`
2. Ad-hoc Node script in `/tmp/bench-*.js` requiring
   `out/parallelSearch.js` etc.
3. Measure 2-3 cache-hot runs, take the min/median.

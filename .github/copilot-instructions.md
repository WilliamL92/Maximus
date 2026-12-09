# Maximus — Copilot / AI Agent Instructions

> Read this file BEFORE making any change. It describes the architecture,
> the performance invariants, and the project's non-negotiable rules.

## 1. Product mission

VS Code extension that opens, browses, **edits** and **searches** text
files of **several hundred GB** without saturating RAM or disk. Every
implementation decision must be evaluated against this contract.

**Perf target**: a 2 GB / 40 M-line file must open, search, edit and save
in a few seconds max on a standard developer machine. No synchronous
**O(file_size)** operation on the main thread, **ever**.

## 2. Architecture (overview)

```
┌────────────────────────┐    postMessage     ┌────────────────────────┐
│  Webview (media/*.js)  │ ◄────────────────► │  Extension (src/*.ts)  │
│  - Virtual scroll      │                    │  - CustomEditorProvider│
│  - Hits cache visible  │                    │  - HitStore (compact)  │
│  - Render rAF          │                    │  - EditOverlay         │
└────────────────────────┘                    └───────────┬────────────┘
                                                          │ Worker pool
                                              ┌───────────▼────────────┐
                                              │ worker_threads (N=cpu) │
                                              │ - searchWorker.ts      │
                                              │ - indexWorker.ts       │
                                              │ - replaceWorker.ts     │
                                              │ Transferable Typed Arr │
                                              └────────────────────────┘
```

### Key components

- [src/extension.ts](src/extension.ts) — entry point, registers the custom editor.
- [src/customEditor.ts](src/customEditor.ts) — `MaximusEditorProvider`,
  webview message dispatch, drives search/save/replace/index. Everything
  that changes a document (edits, undo/redo, save, revert, Replace All)
  runs through **one FIFO queue per document** (`MaximusDocument.enqueue`),
  so operations never interleave. Also holds the undo history and the
  edit revision protocol (see § Webview ↔ Extension).
- [src/lineIndex.ts](src/lineIndex.ts) — `SparseLineIndex`: parallel
  arrays of *anchors* `(anchorLines[i], anchorOffsets[i])`, one roughly
  every `step` lines (step=1000) — not necessarily on exact multiples of
  `step`. Memory O(N/step). Resolving a line = binary search for the
  nearest anchor + local scan over ~`step` lines. `patchSparseIndex`
  moves/renumbers the anchors after a save without re-reading the file.
- [src/parallelIndex.ts](src/parallelIndex.ts) +
  [src/indexWorker.ts](src/indexWorker.ts) — parallel indexing at open
  time. Each worker counts the `\n` of its byte range and returns one
  anchor per `step` newlines (Float64Array via Transferable): memory is
  O(lines/step) end to end, never one entry per line.
- [src/parallelSearch.ts](src/parallelSearch.ts) +
  [src/searchWorker.ts](src/searchWorker.ts) — parallel search, returns
  a `HitStore`. The number of stored hits is capped (`maxHits`, derived
  from the machine's RAM; the store is then flagged `truncated`).
- [src/hitStore.ts](src/hitStore.ts) — compact hit storage:
  `Uint32Array` line (`Float64Array` past 2^32 lines) + `Uint32Array`
  column + `Uint16Array` length = 10 bytes/hit. The batches posted by the
  workers are kept as they arrive; `seal()` only builds a directory of
  them. `hitsInRange(lo, hi)` (binary search O(log N)), `firstAtOrAfter`,
  `lastAtOrBefore`, `at(i)`. **Always prefer these APIs over storing a
  `Hit[]`.**
- [src/editOverlay.ts](src/editOverlay.ts) — edits overlay
  (patches/insertions/deletions; deletions are ranges, see
  [src/lineRangeSet.ts](src/lineRangeSet.ts)). `save()` has two paths:
  in place (`canWriteInPlace` → `writeInPlace`: pwrite if
  bytes-equivalent) and rewrite (`copyWithEdits`: binary copy with 16 MB
  buffers, ping-pong I/O pipeline, into a temporary file renamed over the
  original). Returns `{ inPlace, shifts, newSize, endsWithNewline }` so
  the caller can either skip reindexing (in-place) or **patch the index
  incrementally** via `patchSparseIndex` — line insertions and deletions
  included.
- [src/atomicFile.ts](src/atomicFile.ts) +
  [src/safeRename.ts](src/safeRename.ts) — the "temporary file, then
  atomic rename" plumbing shared by Save, Save As and Replace All:
  unpredictable `O_EXCL` tmp name, symlinks edited *through*, permission
  bits kept, cleanup on every error path and of leftovers from a crashed
  session, rename retried on the transient locks of Windows
  (EPERM/EACCES/EBUSY).
- [src/fileIdentity.ts](src/fileIdentity.ts) — what the file looked like
  when it was indexed (size, mtime, digest of 16 small samples). Checked
  before every save: a file rewritten by another program is never
  overwritten with offsets that no longer mean anything.
- [src/replaceAll.ts](src/replaceAll.ts) +
  [src/replaceWorker.ts](src/replaceWorker.ts) — Replace All in a worker
  thread (bytes engine for literals, RegExp engine otherwise). The worker
  writes the temporary file and returns the sparse index of the *new*
  file with its result: no reindexing pass afterwards.
- [src/byteScan.ts](src/byteScan.ts) — word-at-a-time byte helpers shared
  by the workers (`countNewlines`, `scanForAnchors`, `lowerAsciiInto`,
  `utf16Units`…).
- [src/parallelism.ts](src/parallelism.ts) — `AbortFlag` (cancellation
  that terminates workers at once), worker count selection.
- [src/search.ts](src/search.ts) — option types and the pure helpers that
  define what a pattern / a replacement template means.
- [src/fileReader.ts](src/fileReader.ts) — reads line ranges via the
  index, without loading the file in memory. Lines longer than 64 KB are
  returned truncated (and flagged as such).
- [media/main.js](media/main.js) — webview: virtual scroll, anchored
  rendering, windowed hits cache, Ctrl+F search bar, caret/selection and
  editing.
- [media/main.css](media/main.css) — styles.

## 3. Non-negotiable rules

### Performance
- **Never** read the entire file (`readFile`, `readFileSync`) on a
  potentially huge file.
- **Never** run an O(file_size) operation on the Node main thread; use
  `worker_threads`.
- **Never** store a full hits array. Use `HitStore`.
- **Never** keep the entire file text in memory (`fileReader` reads on
  demand via the index offsets).
- Prefer **typed arrays + Transferable** to JS objects when moving
  large volumes between workers and main.
- Any UI progress: **throttle to per-mille** (`Math.floor(b/total*1000)`)
  or 80 ms — never one postMessage per chunk.
- Buffers: `Buffer.indexOf` (memmem SIMD via libc) > manual JS scan to
  *find* a needle. To count `\n` or lower-case ASCII over a whole chunk,
  use the word-at-a-time helpers of [src/byteScan.ts](src/byteScan.ts):
  `indexOf` in a loop collapses on files made of very short lines.

### RAM
- Allocate **one** reusable buffer per worker
  (`Buffer.allocUnsafe(CHUNK)`), not one per chunk. Unless required
  (content transferred to main).
- `EditOverlay` only stores edited lines (Map), **not** unchanged lines.
- Prune webview caches (`pruneCache`) outside the visible window.

### Parallelization
- Worker pool sized by `os.availableParallelism()`. Able to fall back to
  1 worker for small files (`MIN_PARALLEL_BYTES = 16 MB`).
- Search ranges are **aligned on line starts** via the `SparseLineIndex`
  anchors (free, no re-scan). Index ranges are plain byte ranges: `\n` is
  one byte, so counting per range is exact.
- On abort: `worker.terminate()` immediately, don't wait for natural end
  (`AbortFlag.onAbort` — a worker stuck in a pathological regex never
  posts another message).
- Worker threads use synchronous I/O on purpose: it keeps libuv's
  4-thread pool free for the extension host.
- Workers open and close the file with `openSync` / `closeSync`, never
  through a `FileHandle`: a worker terminated while an asynchronous
  `close()` is still pending leaves the descriptor open for the life of
  the extension host (see the workers rules). The main thread awaits
  `terminate()` before anything is renamed over the file.

### Webview ↔ Extension
- IPC = JSON-serializable `postMessage`. No functions, no circular
  references.
- Every message carries a `requestId` for req/resp flows and to
  invalidate late responses.
- The webview must NEVER own the full hits array; it requests
  `queryHitsRange(lineFrom, lineTo)` for its visible window.
- **Edits carry a revision.** The webview applies a keystroke locally and
  sends it with `rev` (the document revision it last saw) and what it had
  on the edited lines (`prev`, or `expectFrom` / `expectTo` for a range).
  The extension applies it only if `rev` is current and the content
  matches; otherwise nothing is applied, `rev` moves on and the view is
  told to reload (`editRangeApplied` with `undone: true`). Every answer
  carries `rev` and `seen` (number of edits processed) so the webview
  knows whether its own in-flight edits are included.
- A line that is only partially loaded (longer than 64 KB, shown
  truncated) is never edited in place — what is not loaded would be
  lost. It can only be replaced or deleted as a whole
  (`PartialLineError`).

### Save
- Always try the **in-place** path (`pwrite`) first if the edits are
  only bytes-equivalent single-line patches → no copy, no reindex.
- Otherwise: rewrite (`copyWithEdits`) with 16 MB binary buffers and a
  **ping-pong I/O pipeline** (start the next `read` before awaiting the
  current `write`), write to `<file>.maximus-tmp-*` then atomic `rename`.
  Go through [src/atomicFile.ts](src/atomicFile.ts) (`createTmp`,
  `commitTmp`, `discardTmp`) — never hand-roll the tmp file.
- After an in-place save, **skip the rebuild** (no byte moved).
- After a rewrite that returns `shifts !== null`, **patch the index
  incrementally** via `patchSparseIndex` — O(anchors + shifts) instead of
  a full rebuild O(file_size). This covers single-line edits, multi-line
  content, insertions and deletions. A full rebuild is only needed when
  `shifts === null` (the file grew behind our back) or when
  `patchSparseIndex` returns `false` (a large insertion would leave more
  than `step × 8` lines between two anchors).
- **Before writing**: check the file is still the one that was indexed
  (`stillDescribes`). If another program rewrote it, refuse the save —
  the edits are positioned by offsets of the old content.
- **Before the rename**: release every handle on the file (reader,
  running search). Windows refuses to replace a file that is open
  anywhere, even for reading; `safeRename` only retries the locks held by
  *other* programs.
- **Durability**: by default a rewrite ends once the operating system
  has taken the bytes — nothing is flushed, the save is as fast as the
  copy. With `maximus.durableSave` the data is `fdatasync`ed before the
  rename and the directory after it: a power cut can then never leave a
  damaged file, but the save waits for the physical write of the whole
  file. Do not make that the default without benching it (measured on a
  128 MB file: ×1.7 on ext4, ×3 on NTFS). The in-place path always
  flushes (a few bytes, a few ms).

### Virtual scrollbar
- `MAX_SPACER_PX = 30_000_000` (browser limit). Beyond that the
  scrollbar is **compressed**: `scale = spacerHeight / virtualHeight < 1`.
- In compressed mode, 1 px of scrollTop = several virtual lines. Any
  "viewport bottom" detection must use `endSnapPx()` proportional to
  the compression — not a constant offset.
- The `anchored` mode (jumpToLine, hit navigation) computes
  `firstVisible` directly from `anchorLine`, not via `scrollTop`, to
  avoid precision drift.

## 4. Agent edit workflow

1. **Read** the relevant files in full before editing.
2. **Compile**: `npm run compile` (TypeScript). The `media/*.js` is not
   compiled.
3. **Bench if you touch a hot path** (search, index, save, render).
   Create a throwaway script in `/tmp/bench-*.js` that measures
   before/after on `samples/huge.{csv,log,...}`.
4. **Don't break the existing fast path** when adding a general one:
   add a `tryFastPath()` that tries, and bails to the general path on
   failure.
5. **Bump the version** in [package.json](package.json) if you rebuild
   a `.vsix` for installation (otherwise VS Code may cache the old
   webview). Bumping the version is also what triggers a Marketplace
   release on the next push to `master`.
6. **Package locally** (for ad-hoc install / smoke test):
   ```bash
   npm run compile
   npx --yes @vscode/vsce package   # vsce 4.x needs Node >= 22
   code --install-extension maximus-<version>.vsix --force
   ```
7. **Release** (Marketplace): push to `master`. The
   [.github/workflows/deploy.yml](.github/workflows/deploy.yml)
   workflow packages, runs `vsce publish` against
   `maximus1.maximus` (PAT in the `VSCE_PAT` repo secret), creates the
   git tag `v<version>` and a GitHub Release. The job skips itself if
   the tag already exists, so pushes that don't bump the version are
   no-ops. The vsce version is pinned in the workflow (`VSCE_VERSION`);
   bump it there on purpose, not implicitly.

## 5. Anti-patterns to systematically reject

- ❌ `fs.readFileSync(hugeFile)` — blows up RAM.
- ❌ `text.split('\n')` on full content — V8 string + array overhead.
- ❌ `lookup.indexOf(needle, mp)` in a per-line loop without bounding
  the end (cf. O(N²) bug fixed in [src/searchWorker.ts](src/searchWorker.ts)).
- ❌ Storing `state.hits = [{line, col, len}, ...]` on the webview side.
- ❌ `postMessage` per hit / per chunk without throttling.
- ❌ `Buffer.concat([carry, slice])` on every 4 MB chunk in a tight
  loop if avoidable.
- ❌ Applying an edit, an undo or a save outside the document queue
  (`doc.enqueue`) — operations would interleave with a running save.
- ❌ Renaming over the file while a reader or a search still holds it
  (fails on Windows).
- ❌ Reindexing after an in-place save (nothing moved).
- ❌ Full reindex after a surgical rewrite that returned `shifts` — use
  `patchSparseIndex` instead.
- ❌ Sequential `await read(…); await write(…)` in a copy loop — use the
  ping-pong pipeline so the next read overlaps the current write.
- ❌ Detecting scroll bottom with a constant threshold in real pixels
  (ignores the compression scale).
- ❌ Search/save/index running on the main thread.
- ❌ `Math.random()` for any token used in a security context (CSP
  nonce, tmp file suffix). Use `crypto.randomBytes`.
- ❌ Predictable tmp file names (`<file>.tmp`, `<file>.tmp-<ts>` alone).
  Always combine timestamp **and** random suffix, and open with
  `'wx'` (`O_EXCL`).
- ❌ Forwarding raw `err.stack` or full `String(err)` to the webview.
  Use a sanitizer that keeps only the first line of `err.message`.
- ❌ Trusting webview message fields without type/range/size validation
  at the dispatch boundary.
- ❌ Interpolating raw values into the HTML template without coercion
  (`Number(...)`, `escapeHtml(...)`, `JSON.stringify(...)`).

## Security (non-negotiable)

- **CSP**: `default-src 'none'; script-src 'nonce-${nonce}'; …`. The
  nonce MUST come from `crypto.randomBytes(>=16)`. No `'unsafe-eval'`.
- **HTML template interpolation**: every `${...}` value MUST be coerced
  to a safe type — integers via `Number`/`Math.floor` with bounds,
  strings via `escapeHtml`, JSON via `JSON.stringify`.
- **Line rendering** in the webview MUST escape its source. The three
  current paths (`escapeHtml`, `hljs.highlight().value`,
  `colorizeDelimited`) all do; any new renderer must too. Status text
  uses `textContent`, not `innerHTML`.
- **Tmp files**: name = `<file>.maximus-tmp-<ts>-<crypto-hex>`. Open
  with `'wx'` (`O_EXCL`) so a pre-existing symlink/file is rejected.
  Cleanup in `catch { unlink(tmp) }` on every error path. All of it lives
  in [src/atomicFile.ts](src/atomicFile.ts): the tmp file is created with
  the permission bits of the file it replaces (never more readable), and
  only regular files are ever written to.
- **Boundary input validation** in `onMessage`: every webview message
  must be type/range/size checked at the boundary (ints via
  `Number.isInteger`, strings via length cap). Edits capped at 8 MiB,
  query strings at 64 KiB. Validation runs once per message — never
  inside a hot per-line loop.
- **Error sanitization** for the webview: use `safeErrorMessage(e)`
  (first line of `e.message`, ≤ 500 chars). Never forward `e.stack`.
- **Worker isolation**: user-supplied regex compiles and runs inside
  `searchWorker` / `replaceWorker`, never on the extension host thread.
  Keep cancellation paths working (`worker.terminate()`) so a
  pathological regex never freezes the extension host.
- **Bounded results**: the number of stored hits is capped
  (`defaultMaxHits`), and one `hitsInRange` call returns at most
  `MAX_HITS_PER_QUERY` hits — a pattern like `e` on a 100 GB file must
  not exhaust the memory of the extension host.

## 6. Review checklist (apply to every PR)

- [ ] No O(file_size) RAM allocation.
- [ ] If new worker: reused buffers, batches in Transferable typed
      arrays.
- [ ] If hot-path change: before/after bench committed to `/tmp` and
      result reported in the description.
- [ ] UI progress throttled (per-mille or ≥ 80 ms).
- [ ] Aborts propagated and workers terminated on cancel.
- [ ] No regression on other samples (`huge.log`, `huge.csv`,
      `huge.json`, `huge.ndjson`).
- [ ] If webview change: no full hit storage, windowed requests via
      `queryHitsRange`.
- [ ] If new tmp file: `crypto.randomBytes` suffix + `'wx'` flag +
      cleanup on error.
- [ ] If new webview message: validation at the dispatch boundary.
- [ ] If new error path forwarded to the webview: routed through
      `safeErrorMessage`.
- [ ] If new HTML template variable: coerced (`Number` /
      `escapeHtml` / `JSON.stringify`).

## 7. Bench data (reference)

On `samples/huge.csv` (2 GB, 43 M lines), cache hot, 12-core machine:

| Operation | Target |
|---|---|
| Open + parallel index | < 5 s |
| Search literal needle 4-9 chars | 4–6 s |
| Save in-place (3 lines same size) | < 50 ms |
| Save surgical rewrite (3 lines, different size) | ~6 s |
| Save reindex via `patchSparseIndex` (any edit, insertions/deletions included) | < 50 ms (vs ~9 s full rebuild) |
| Scroll / hit nav | perceived 60 fps, never blocking |

Any regression > 20 % on these targets must be justified.

---
applyTo: "src/adapters/workers/**/*.ts"
description: "Rules specific to worker_threads (CPU-bound, isolated)"
---

# Workers (CPU-bound)

## Context
`index-worker.ts`, `search-worker.ts` and `replace-worker.ts` run in
`worker_threads`, each bundled on its own (`out/index-worker.js`,
`out/search-worker.js`, `out/replace-worker.js`). Isolated from the host: no
`vscode`, no DOM, no `console.log` (it goes nowhere). They talk only through
`parentPort.postMessage`; the host side is `WorkerIndexBuilder`,
`WorkerSearchEngine` and `WorkerReplaceEngine` over `run-workers.ts`.

## Rules
- **Open and close the file synchronously** (`openSync`, `closeSync`): a
  worker terminated while an asynchronous close is pending keeps the
  descriptor, and Windows then refuses to rename the file.
- **Reuse a buffer nothing keeps a view on**: the index worker reads every
  chunk into one 4 MB buffer; the scanners slide a window over their own
  buffer (`ScanBuffer`), keeping only the unfinished line. Buffers
  transferred to the host are allocated fresh for the next batch
  (`hit-batcher.ts`).
- **Transferables**: post typed arrays with `[array.buffer]` as the second
  argument of `postMessage`. Never touch a buffer after transferring it.
- **Batch size**: 16,384 hits (`hit-batcher.ts`: lines `Uint32Array`, or
  `Float64Array` past 4 billion lines; columns `Uint32Array`; lengths
  `Uint16Array`), appended to `HitStore` as they come, until the hit limit
  (`hit-limit.ts`) stops the search.
- **First hit mode** (`SearchJob.first`, for Ctrl+D): `FirstHit` skips the
  hits before `first`, sends the first one at once and throws
  `FirstHitFound`, which the worker catches to post `done`. The host
  (`WorkerMatchFinder`) reads the first 16 MB with one worker, then shares
  the rest as a search does and keeps the first hit of the earliest range.
- **Range boundaries** come from the host, aligned on line starts by the
  sparse index. Do not re-align.
- **Counting `\n`**: `countNewlines` (`bytes/newline-scan.ts`, four bytes per
  step); never `toString` then split.
- **No regex on the literal path**: `LiteralScanner` jumps from match to
  match with `Buffer.indexOf`, counting line feeds in between;
  `RegexScanner` runs only when the search is a regex.
- Whole word: check the bytes before and after, no string conversion.
- Case-insensitive: lower-case each chunk once (`lowerAsciiInto`), not per
  line.
- **Replace All writes raw bytes**: a literal is replaced on the bytes, the
  rest copied as it is (`Buffer#copy`, no view per match); a regex works
  line by line and copies untouched lines and every terminator byte for
  byte. The worker returns the new file's anchors, never its lines.

## Anti-patterns
- ❌ `parentPort.postMessage({ hits: bigArray })` without a transfer list.
- ❌ `Buffer.allocUnsafe(chunk)` on every read where nothing keeps a view on
  the previous one.
- ❌ `chunk.toString("utf8")` to scan: stay in bytes.
- ❌ `JSON.stringify` to transfer.
- ❌ Looking for the end of a line through the whole remaining chunk:
  O(chunk × lines).

## Minimal UTF-8 decoding
A hit's column is counted in UTF-16 units, so `LiteralScanner` counts the
units between the previous hit of the line and this one (`utf16Units`): a
line full of hits is measured once. That is the only UTF-8 cost accepted,
bounded by the width of a line, not the chunk.

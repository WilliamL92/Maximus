---
applyTo: "src/adapters/workers/**/*.ts"
description: "Rules specific to worker_threads (CPU-bound, isolated)"
---

# Workers (CPU-bound)

## Context
`index-worker.ts` and `search-worker.ts` run in `worker_threads`, each bundled
on its own (`out/index-worker.js`, `out/search-worker.js`). Isolated from the
host: no `vscode`, no DOM, no `console.log` (it goes nowhere). They talk only
through `parentPort.postMessage`; the host side is `WorkerIndexBuilder` and
`WorkerSearchEngine` over `run-workers.ts`.

## Rules
- **Reuse a buffer nothing keeps a view on**: the index worker reads every
  chunk into one buffer. The literal scanner keeps the previous chunk's tail
  as a `subarray` carry, so `readChunks` (`scan-range.ts`) hands it a new
  chunk each time. Buffers transferred to the host are allocated fresh for
  the next batch (`hit-batcher.ts`).
- **Transferables**: post typed arrays with `[array.buffer]` as the second
  argument of `postMessage`. Never touch a buffer after transferring it.
- **Batch size**: 16,384 hits (`hit-batcher.ts`, `Int32` line and column,
  `Int16` length), appended to `HitStore` as they come.
- **Range boundaries** come from the host, aligned on line starts by the
  sparse index. Do not re-align.
- **Counting `\n`**: a tight byte loop or `Buffer.indexOf(0x0a, from)`; never
  `toString` then split.
- **No regex on the literal path**: `LiteralScanner` jumps from match to
  match with `Buffer.indexOf`, counting line feeds in between;
  `RegexScanner` runs only when the search is a regex.
- Whole word: check the bytes before and after, no string conversion.
- Case-insensitive: lower-case each chunk once (`toLowerAscii`), not per
  line.

## Anti-patterns
- ❌ `parentPort.postMessage({ hits: bigArray })` without a transfer list.
- ❌ `Buffer.allocUnsafe(chunk)` on every read where nothing keeps a view on
  the previous one.
- ❌ `chunk.toString("utf8")` to scan: stay in bytes.
- ❌ `JSON.stringify` to transfer.
- ❌ Looking for the end of a line through the whole remaining chunk:
  O(chunk × lines).

## Minimal UTF-8 decoding
A hit's column is counted in characters, so `LiteralScanner` decodes the
line's prefix: `bytes.toString("utf8", cursor.lineStart, found).length`. That
is the only UTF-8 cost accepted, bounded by the width of a line, not the
chunk.

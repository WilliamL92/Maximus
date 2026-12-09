---
name: performance
description: Use when touching a hot path (open, index, read, search, Replace All, save, scroll, render), adding a worker, changing memory use, or when something feels slow on a big file. Trigger words: "slow", "fast", "performance", "perf", "bench", "benchmark", "memory", "RAM", "huge file", "GB", "worker", "throttle", "progress", "scroll", "freeze", "lag".
---

# Performance: the product

Decision record: `docs/adr/0009-performance-invariants.md`. A 2 GB,
40-million-line file opens, searches, edits and saves in seconds; a 100 GB
file opens without filling the memory. The extension host is one thread
shared by every extension: blocking it freezes all of VS Code.

## Never

- `fs.readFile` / `readFileSync` on the user's file, or any O(file size) work
  on the host's main thread: it belongs in a worker.
- `text.split("\n")` on more than a chunk; a `Hit[]` of all hits; a
  per-line `postMessage`; one message per chunk without a gate.
- A full reindex after an in-place save (no byte moved), or after a surgical
  rewrite that returned `shifts` (`patchSparseIndex` instead).
- A sequential `await read; await write` copy loop: `ByteCopier` overlaps
  the next read with the current write (16 MB ping-pong buffers).
- A constant pixel threshold for "scrolled to the bottom": the scrollbar is
  compressed above 30 million pixels (`webview` skill).
- `Buffer.concat` of the carry with each 4 MB chunk in a tight loop, or a new
  buffer per chunk in a worker when one reused buffer does.

## Always

- **Workers for scans.** `WorkerIndexBuilder` and `WorkerSearchEngine` run
  one worker per core (`workerCount`: the `maximus.searchWorkers` setting,
  one below 16 MB, at least 4 MB each). Ranges start on index anchors
  (`splitByAnchors`), so a worker knows its first line number without a
  scan.
- **Typed arrays across threads**, transferred, never copied: line starts as
  `Float64Array`, hits as `Int32Array`/`Int16Array` batches of 16,384.
- **Gates on progress**: `PermilleGate` (a new per mille) or `IntervalGate`
  (80 ms), created per operation.
- **`Buffer.indexOf`** (memchr / memmem) over hand-written byte loops.
- **Abort for real**: a cancelled search terminates its workers at once.
- **Cache only the window**: the webview keeps the lines around the
  viewport and the hits of those lines (`queryHitsRange`).

## Where the time goes

| Path | Cost | Code |
|------|------|------|
| Open | one parallel scan for line feeds | `OpenDocument`, `index-worker.ts`, `merge-line-starts.ts` |
| Read 60 lines | seek to the anchor, scan at most `indexEveryNLines` lines | `FsLineReader`, `line-offsets.ts` |
| Search | parallel scan, literal (`LiteralScanner`, memmem) or regex per line (`RegexScanner`) | `WorkerSearchEngine` |
| Save, same byte lengths | `pwrite` of the edited lines only | `in-place-save.ts` |
| Save, other lengths | copy of untouched bytes, no decoding | `surgical-rewrite.ts`, `byte-copy.ts` |
| Index after a save | nothing, a shift, or a rebuild | `SaveDocument.refreshIndex` |
| Replace All | streamed, line by line, into a temporary file | `StreamReplaceWriter`, `line-stream.ts` |

## Bench

A change to a hot path is measured against the build before it, on the same
machine, cache warm, within 20 % or better on every step:

```bash
node tools/bench/bench-file.mjs samples/bench-2g.log 2048   # once
npm run compile && cp -r out ../maximus-out-before    # the build before (from its commit)
node tools/bench/bench.mjs <out-dir> samples/bench-2g.log --replace
```

`tools/bench/bench.mjs` loads a built `out/extension.js` against a stand-in
`vscode` module and prints, in ms: open, four searches, 200 random reads,
the three saves, Replace All, and the memory. It edits and rewrites the file:
bench a copy. Reference, 2 GB and 44.6 million lines, 28 cores, NVMe:

| open | literal | rare | regex | case + word | 200 reads | in place | surgical | line count | Replace All |
|------|---------|------|-------|-------------|-----------|----------|----------|------------|-------------|
| 374 | 872 | 678 | 984 | 666 | 42 | 351 | 648 | 1131 | 83077 |

On 200 MB the medians of seven searches are 233, 109, 159 and 172 ms (literal,
rare, regex, case + word): most of that is starting a worker per core, which
is why each worker is a single bundled file (ADR 0010).

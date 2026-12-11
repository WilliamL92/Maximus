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
- A full reindex after a save: an in-place save moves no byte, and a
  rewrite patches the index (`patchSparseIndex`, lines added or removed
  included).
- A sequential `await read; await write` copy loop: `EditedCopy` overlaps
  the next read with the current write (16 MB ping-pong buffers) and sends
  each window out in one gathered write.
- An asynchronous `open` or `close` of the file in a worker: a worker
  terminated while a close is pending keeps the descriptor, and Windows
  then refuses every rename of the file (saves failed with `EPERM`). Workers
  use `openSync` / `closeSync`, and `run-workers.ts` settles only once every
  thread is gone.
- A view (`subarray`) per small copy in a per-match loop: `Buffer#copy`
  allocates nothing, and Replace All copies twice per replacement.
- A constant pixel threshold for "scrolled to the bottom": the scrollbar is
  compressed above 30 million pixels (`webview` skill).
- `Buffer.concat` of the carry with each 4 MB chunk in a tight loop, or a new
  buffer per chunk in a worker when one reused buffer does.
- Counting the line feeds of a worker's whole range to number its hits: it
  counts from the last index anchor before a hit (`LineCursor`, ADR 0015).
- A lowered copy of the bytes for a case-insensitive search (`NeedleFinder`
  folds ASCII letters as it searches), or text decoded a megabyte at a
  time: the UTF-8 decoder is several times slower on such strings than on
  32 KB, and strings that large pile up in every worker's heap (the host's
  peak rose by 190 MB on 12 workers). Decode 32 KB at a time
  (`line-pieces.ts`, `NeedleFinder`).
- One worker round per hit to pass over: Ctrl+D leaves a deleted range or a
  line too long to be shown in one step, whatever the hits in it.
- Anchors as plain arrays handed to workers: they would be copied on the
  main thread for every search, O(anchors).

## Always

- **Workers for scans.** `WorkerIndexBuilder` and `WorkerSearchEngine` run
  one worker per core (`workerCount`: the `maximus.searchWorkers` setting,
  never more than the cores, one below 16 MB, at least 8 MB each); Replace
  All runs in one worker. Search ranges start on index anchors
  (`splitByAnchors`), so a worker knows its first line number without a
  scan.
- **Typed arrays across threads**, never copied: hits transferred in
  batches of 16,384 (lines `Uint32Array`, or `Float64Array` past 4 billion
  lines; columns `Uint32Array`; lengths `Uint16Array`); the index anchors
  are `Float64Array`s over a `SharedArrayBuffer` (`newAnchors`), so a search
  hands each worker a view of the anchors in its range in O(1)
  (`lineMarksWithin`). Anchors are never changed once installed: a patch
  or a rebuild brings new arrays.
- **One queue per document**: saves, edits and Replace All never run side
  by side, so no lock is held during a long write; reads wait only for the
  edits before them (`extension-host` skill).
- **Gates on progress**: `PermilleGate` (a new per mille) or `IntervalGate`
  (80 ms), created per operation.
- **`Buffer.indexOf`** (memchr / memmem) over hand-written byte loops, but
  for what was measured faster: line feeds counted four bytes at a time
  (`newline-scan.ts`), a literal with ASCII case folded found by a regular
  expression over a Latin-1 view (`NeedleFinder`), and the UTF-16 column of
  a short run counted without decoding it (`utf16Units`).
- **Abort for real**: a cancelled search terminates its workers at once.
- **Cache only the window**: the webview keeps the lines around the
  viewport and the hits of those lines (`queryHitsRange`).

## Where the time goes

| Path | Cost | Code |
|------|------|------|
| Open | one parallel scan for line feeds, four bytes at a time, a word read byte by byte only where an anchor falls; one anchor kept per `step` lines | `OpenDocument`, `AnchorScanner`, `merge-anchors.ts` |
| Read 60 lines | seek to the anchor or a nearer recent line start, scan at most `indexEveryNLines` lines | `FsLineReader`, `ReadHints`, `line-offsets.ts` |
| Search | parallel scan; a literal by memmem or a folding regex (`LiteralScanner`, `NeedleFinder`); a regex on 32 KB of decoded lines, over the whole piece first when it cannot cross a line end (`RegexScanner`, `RegexLines`); lines numbered from the last anchor (`LineCursor`) | `WorkerSearchEngine` |
| Save, same byte lengths | the edited lines written over the old bytes | `in-place-save.ts` |
| Save, other lengths | copy of untouched bytes, no decoding | `EditedCopy.ts`, `plan-edits.ts` |
| Index after a save | nothing, a patch, or (rarely) a rebuild | `SaveDocument`, `patch-sparse-index.ts` |
| Replace All | one worker: a literal on raw bytes, a regex per line on 32 KB pieces, its template read once (`compileReplacement`); it returns the new file's anchors | `replace-worker.ts`, `WorkerReplaceEngine` |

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

That table predates ADR 0015. Measured since on a 12 core WSL machine, one
worker on 256 MB against the build before: a search finding nothing about
1.8 times faster, a rare literal 2 times, a sparse regex 1.5 to 1.8 times, a
regex Replace All with groups 2.3 times, a literal one 1.2 times, the index
scan 1.6 times; searches matching on most lines unchanged. Peak memory of
the host during a regex search on 12 workers: about 640 MB before, 270 MB
after. Measure memory with every change to a worker: `process.memoryUsage()`
sampled during the run, workers included, since they are threads of the
host. Rerun the
reference on the 28 core machine to refresh it.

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
  then refuses every rename of the file (saves failed with `EPERM`). Jobs
  use `openSync` / `closeSync`, and `pool-worker.ts` posts a job's last
  message only once its files are closed: a run ends when every job has
  let go of the file.
- A thread started per job: `WorkerPool` keeps its threads 20 s between
  jobs (ADR 0016); starting 12 costs 200 ms, more than a whole Ctrl+D.
- A buffer allocated per job in a pooled thread: a thread waiting for work
  runs no garbage collection, so each job's garbage stays (32 MB a thread
  after 20 jobs). Take the thread's own (`threadBuffer`).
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

- **Workers for scans**, from the pool. `WorkerIndexBuilder` and
  `WorkerSearchEngine` run one job per core (`workerCount`: the
  `maximus.searchWorkers` setting,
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
- **Progress at each 0.1 %**: a bar moves on a new per mille
  (`PermilleGate`, one per operation), never on a timer, and shows the
  value it gets, without animation; only a search's running count streams
  every 80 ms (`IntervalGate`) (ADR 0020).
- **`Buffer.indexOf`** (memchr / memmem) over hand-written byte loops, but
  for what was measured faster: line feeds counted four bytes at a time
  (`newline-scan.ts`), a literal with ASCII case folded found by a regular
  expression over a Latin-1 view (`NeedleFinder`), and the UTF-16 column of
  a short run counted without decoding it (`utf16Units`).
- **Abort for real**: a cancelled run raises its stop cell; each job stops
  at its next read (1 MB for a search or Replace All, 4 MB for the index),
  and a thread that has not within 250 ms is terminated (ADR 0016).
- **Cache only the window**: the webview keeps the lines around the
  viewport and the hits of those lines (`queryHitsRange`).

## Where the time goes

| Path | Cost | Code |
|------|------|------|
| Open | one parallel scan for line feeds, four bytes at a time, a word read byte by byte only where an anchor falls; one anchor kept per `step` lines | `OpenDocument`, `AnchorScanner`, `merge-anchors.ts` |
| Read 60 lines | seek to the anchor or a nearer recent line start, scan at most `indexEveryNLines` lines | `FsLineReader`, `ReadHints`, `line-offsets.ts` |
| Search | parallel scan; a literal by memmem or a folding regex (`LiteralScanner`, `NeedleFinder`); a regex on 32 KB of decoded lines, over the whole piece first when it cannot cross a line end (`RegexScanner`, `RegexLines`); lines numbered from the last anchor (`LineCursor`) | `WorkerSearchEngine` |
| Save, same byte lengths | the edited lines written over the old bytes | `in-place-save.ts` |
| Save, other lengths | copy of untouched bytes, no decoding; where the file system clones, a clone and only the bytes from the first edit on (ADR 0018) | `EditedCopy.ts`, `plan-edits.ts`, `clone-temp.ts` |
| Index after a save | nothing, a patch, or (rarely) a rebuild | `SaveDocument`, `patch-sparse-index.ts` |
| Replace All | one worker: a literal on raw bytes, a regex per line on 32 KB pieces, its template read once (`compileReplacement`); it returns the new file's anchors | `run-replace-job.ts`, `WorkerReplaceEngine` |

## Bench

A change to a hot path is measured against the build before it, on the same
machine, within 20 % or better on every step:

```bash
node tools/bench/bench-file.mjs samples/bench-2g.log 2048   # once
npm run compile && cp -r out ../maximus-out-before    # the build before (from its commit)
node tools/bench/bench.mjs <out-dir> samples/bench-2g.log --replace [--json]
```

`tools/bench/bench.mjs` loads a built `out/extension.js` against a stand-in
`vscode` module and prints, in ms: open, four searches, 200 random reads,
Ctrl+D to a match off screen, the three saves, Replace All, and the peak
memory of the process, workers included (they are threads of the host). It
edits and rewrites the file: bench a copy. Disk writes are noisy on a
laptop: run each build in turn, twice or more, and keep the best. Measure
memory with every change to a worker.

## README bench

The README's *Performance* table compares the release it names with this
tree on 1, 5 and 10 GB, and records the fingerprint of the code it measured
(ADR 0017). `tools/bench/hot-path.mjs` lists that code and prints the
fingerprint; once the code changes (comments and spacing aside),
`npm run check` fails until the table is measured again:

```bash
npm run bench:readme    # about 1.5 h on a 12 core laptop, 22 GB free
git add README.md       # the table goes in the same commit as the change
```

It builds the release once into `samples/readme-bench/` (`--files <dir>`
for a disk with room), writes each file afresh, runs both builds in turn,
twice, and keeps the best of each. The release stays the one the table
names: moving it (`--since <tag>`) is a decision of its own, since the
table then shows the gains of fewer versions. `--sizes` or `--rounds` make
a trial run that only prints. A rename on the hot path costs a run too: the
fingerprint cannot tell it from a change.

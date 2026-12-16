---
applyTo: "src/adapters/workers/**/*.ts"
description: "Rules specific to worker_threads (CPU-bound, isolated)"
---

# Workers (CPU-bound)

## Context
`pool-worker.ts` runs in the `worker_threads` of `WorkerPool`, bundled on
its own (`out/pool-worker.js`), and runs the jobs it is given one at a
time: `run-index-job.ts`, `run-search-job.ts` or `run-replace-job.ts`,
picked by `job.kind`. Isolated from the host: no `vscode`, no DOM, no
`console.log` (it goes nowhere). Jobs talk only through their `JobChannel`;
the host side is `WorkerIndexBuilder`, `WorkerSearchEngine`,
`WorkerMatchFinder` and `WorkerReplaceEngine` over `WorkerPool` and
`PoolRun` (ADR 0016).

## Rules
- **Open and close the file synchronously** (`openSync`, `closeSync`) and
  close it before the job returns: `pool-worker.ts` posts the job's last
  message after that, and the host may rename the file as soon as every
  job of a run has ended. A thread terminated while an asynchronous close
  is pending keeps the descriptor, and Windows then refuses the rename.
- **Check the stop signal at every read** (`channel.stop.check()`, done by
  `SearchProgress` and `ReplaceProgress`): it throws `JobStopped`, which
  ends the job as `stopped`. A job that does not check within 250 ms has
  its thread terminated.
- **Reuse the thread's buffers**: a pooled thread waiting for work runs no
  garbage collection, so a buffer per job stays. Read into
  `threadBuffer("read", size)` and write from `threadBuffer("write",
  size)`; the scanners slide a window over theirs (`ScanBuffer`), keeping
  only the unfinished line. Buffers transferred to the host are allocated
  fresh for each job (`hit-sinks.ts`).
- **Transferables**: post typed arrays with `[array.buffer]` as the second
  argument of `postMessage`. Never touch a buffer after transferring it.
- **Counts, not hits** (`hit-sinks.ts`, ADR 0019): a search job counts the
  hits of each anchor block of its range (`BlockCounter`) and ends with one
  `Float64Array`; its progress messages carry its running count. A job
  given a `pick` (`HitPicker`) returns at most `max` hits after `from` and
  `skip`, before `untilLine`, and throws `PickComplete` once it has them.
- **Ctrl+D** picks one hit (`max: 1`) from the caret: `runSearchJob`
  catches `PickComplete` to end as `done`. The host (`WorkerMatchFinder`)
  reads the first 16 MB with one worker, then shares the rest as a search
  does and keeps the first hit of the earliest range.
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
- ❌ `Buffer.allocUnsafe(chunk)` on every read, or once per job, where
  nothing keeps a view on the previous one.
- ❌ A loop over the file that never calls `channel.stop.check()`.
- ❌ `chunk.toString("utf8")` to scan: stay in bytes.
- ❌ `JSON.stringify` to transfer.
- ❌ Looking for the end of a line through the whole remaining chunk:
  O(chunk × lines).

## Minimal UTF-8 decoding
A hit's column is counted in UTF-16 units, so `LiteralScanner` counts the
units between the previous hit of the line and this one (`utf16Units`): a
line full of hits is measured once. That is the only UTF-8 cost accepted,
bounded by the width of a line, not the chunk.

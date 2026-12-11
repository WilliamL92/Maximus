# 0016: Workers come from a pool, and stop when asked

- Status: Accepted (2026-12-11)
- Scope: this repo

## Context

Every index, search, Ctrl+D lookup and Replace All started its own worker
threads and terminated them at the end. Starting a thread costs 50 to
150 ms on a 12 core laptop (12 threads: 190 to 250 ms), and more on the 28
core machine of ADR 0010: more than a search of a few hundred megabytes,
and all of a Ctrl+D lookup (45 to 70 ms for a match a few lines away).
Ctrl+D pressed again, or a query typed letter by letter, paid it each time.
A stopped run (a new search, the hit limit, a save) terminated its threads.

Reusing a thread brought its own trap: a thread waiting for work runs no
garbage collection, so every job's buffers piled up in it (20 jobs left
32 MB a thread, 390 MB for 12).

## Decision

1. **One pool for every editor** (`WorkerPool`, made by the provider and
   ended on deactivate), one worker script for every job
   (`out/pool-worker.js`: index, search and Replace All, dispatched on the
   job's `kind`), so the threads that indexed a file run the search that
   follows.
2. **A run takes an idle thread, else one a stopped run is about to give
   back, else a new one** (`PoolRun`, `PooledThread`). A thread idle for
   20 s ends, so the memory goes back once the user is done; an idle
   thread never holds the process open.
3. **Stopping is cooperative**: a run's jobs share one cell of shared
   memory (`stop-signal.ts`), raised on abort, `stopAll` or a failure, and
   read after every read of the file (`SearchProgress`, `ReplaceProgress`,
   the index loop). A job that has not noticed within 250 ms (a regex lost
   in backtracking) has its thread terminated; the pool forgets it.
4. **A job's last message comes after its files are closed** (`done`,
   `error` or `stopped`, posted by `pool-worker.ts` once the job returned):
   a run still ends only when every job has let go of the file, as ADR
   0014 requires before a rename.
5. **A thread keeps its buffers** (`thread-buffers.ts`: one to read into,
   one to write from, kept up to 8 MB) and runs with a 4 MB young
   generation, as fast as V8's default, which grew to 16 MB and stayed so.

## Consequences

- Ctrl+D to a match off screen: 45 to 70 ms before, 3 to 20 ms after. A
  search run again: about 550 ms before, 365 ms after on 1 GB. Results are
  identical (every hit of 13 searches, and Ctrl+D, compared on three
  files).
- 12 threads left idle by an open and a few searches hold about 30 MB more
  than no thread at all; 20 jobs a thread no longer grow it.
- The bench's peak memory is lower: threads are no longer started while
  others end.
- `tools/build-host.mjs` builds two files, `extension.js` and
  `pool-worker.js`; a new kind of job is a new `kind` and runner, not a new
  entry. This amends [ADR 0010](0010-bundled-host-and-workers.md), whose
  last consequence no longer holds.
- The pool's rules are tested with a fake thread (`__tests__/fake-thread.ts`),
  and each job's stop and closed files on a real file.

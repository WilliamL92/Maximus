# 0009: Performance invariants for huge files

- Status: Accepted (2026-12-09); invariant 3 superseded by
  [0019](0019-search-counts-hits-and-reads-them-again.md), invariant 5 by
  [0020](0020-progress-bars-move-at-each-tenth-of-a-percent.md)
- Scope: this repo

## Context

Maximus exists to open text files of 100 GB and more. The extension host is
one Node thread shared by every extension: a single step proportional to the
file size on it freezes the whole editor, and a whole-file buffer does not
fit in memory. These invariants were prose in `AGENTS.md`; the refactor kept
them and gave each one a home in the layers of ADR 0001.

## Decision

1. **No O(file size) work on the host's main thread.** Indexing and search
   run in `worker_threads`, one per core, each on its own byte range
   (`src/adapters/workers/`, plan in `src/domain/index/worker-plan.ts`).
2. **No whole-file allocation.** `SparseLineIndex` keeps one byte offset
   every `maximus.indexEveryNLines` lines (1,000 by default); `EditOverlay`
   keeps only edited lines; the webview keeps only the lines around the
   viewport.
3. **Hits in typed arrays.** `HitStore` holds 10 bytes a hit; the webview
   asks for the hits of the lines it shows (`queryHitsRange`), never for all.
4. **Transferable typed arrays** between workers and the host.
5. **Throttled progress**: a new per mille (`PermilleGate`) or 80 ms
   (`IntervalGate`).
6. **Saves touch what changed.** In place (`pwrite`) when every edit keeps
   its byte length; otherwise a surgical rewrite copying unchanged bytes in
   16 MB blocks without decoding them; when only lines were rewritten, the
   index is shifted (`patchSparseIndex`) instead of rebuilt.
7. **Compressed scrollbar** above 30 million pixels: all scroll arithmetic
   goes through the webview domain's mapping between the real and the
   virtual scroll position.

## Consequences

- Every change to a hot path is measured against the previous build on
  200 MB and 2 GB files (`performance` skill, *Bench*), within 20 % or
  better.
- The refactor that introduced these layers was measured that way: equal or
  faster on every step at 2 GB, and identical results (hits, lines, bytes).

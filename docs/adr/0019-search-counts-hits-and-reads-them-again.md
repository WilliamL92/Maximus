# 0019: A search counts its hits and reads them again where they are needed

- Status: Accepted (2026-12-16)
- Scope: this repo; supersedes invariant 3 of ADR 0009 and item 8 of
  ADR 0014

## Context

A search kept every hit on the extension host, 10 bytes each in
`HitStore`, and the webview asked for the hits of the lines it showed.
On a 40 GB JSON file where a word appears 356 million times:

- past a cap set by the machine's memory (`hit-limit.ts`, 16 M to 268 M
  hits) the workers stopped and the count read "268,448,175+": the last
  88 million hits could not be reached, and the highlights stopped at line
  353,548,715;
- under VS Code the hits reached the host in about 49,000 transferred
  buffers, 2.7 GB in all, and the host's main thread froze for about 30 s
  at 10 % of a case-sensitive search: the progress bar stood still while
  the workers went on.

## Decision

1. **Workers count, they do not collect.** A search worker counts the hits
   of each anchor block of its range (`BlockCounter`) and returns one
   `Float64Array` of counts; its progress messages carry its running count.
   The host keeps the counts as running totals (`HitCounts`): 8 bytes an
   anchor whatever the number of hits, 2.8 MB for that 40 GB file.
2. **Hits are read again where they are needed.** The hits of the lines on
   screen (`queryHitsRange`, at most 50,000 an answer), the n-th hit
   (`queryHitNav`) and the next occurrence of Ctrl+D come from a worker
   that searches again only the blocks holding them (`HitPicker`: from a
   point, skip so many, take at most so many, stop at a line). A block
   holds `maximus.indexEveryNLines` lines.
3. **Only the latest question of each kind is answered**: a new one stops
   the read of the one before. A rename stops and awaits these reads
   (`FileRead`), as it does the search.
4. **The counts belong to one index** (its `generation`): once the index
   changed, an answer reads no hit until the search ran again. A search
   still running, or done and still shown, runs again under its request id
   after a save or a reload; the webview then keeps its view and its
   current hit, and only updates the count.

## Consequences

- No cap: every hit is counted and can be reached, whatever their number;
  the "N+" count and its tooltip are gone.
- The host's memory no longer grows with the hits. On the 40 GB file, under
  VS Code's own runtime: 356 M hits counted in about 10 s, case-sensitive
  or not, the host never frozen; the first, the last or any hit answered
  in a few milliseconds.
- Every visible range and every step to a hit reads the file again: one
  block, or the blocks on screen, paid per question instead of keeping
  gigabytes.
- As before, a search counts the file on disk: lines edited and not saved
  yet are counted as they were, and counted again once saved.

# 0015: Search workers number lines from shared index anchors

- Status: Accepted (2026-12-11)
- Scope: this repo; extends ADR 0009

## Context

An audit of the algorithms behind the long waits (indexing, search, Replace
All) measured where a worker's time went on a 256 MB file:

- a search worker knew only the first line of its byte range, so it counted
  every line feed of the range to number its hits: a third of a search that
  finds nothing, the rest being the scan itself;
- a case-insensitive literal search lowered every byte into a second buffer
  before looking for the needle, which cost as much as the search;
- a regular expression search decoded a megabyte of text at a time, a size
  at which the UTF-8 decoder runs several times slower than on a few dozen
  kilobytes, then cut out and searched every line, matching or not;
- an index worker read byte by byte every four byte word that held a line
  feed, about one word in ten on a log.

The index already knows where every `step`-th line starts. Handing those
anchors to each worker as plain arrays would copy them on the host's main
thread for every search: a few milliseconds at 2 GB, but a tenth of a second
and more past 100 GB, against ADR 0009's first rule.

## Decision

1. **Anchors live in shared memory.** `SparseLineIndex` keeps its anchors in
   `Float64Array`s over a `SharedArrayBuffer` (`newAnchors`), built whole by
   `mergeAnchors` and `patchSparseIndex` and never changed once installed: a
   new index brings new arrays. A search gives each worker views of the
   anchors in its range (`lineMarksWithin`): O(1) on the main thread, and
   nothing is copied on the way to the worker.
2. **Workers count line feeds from the last anchor before a point**
   (`LineCursor`), never from the start of their range: at most `step` lines
   per hit or chunk, nothing for the bytes between two anchors that hold no
   hit. A point less than 16 KB ahead is counted from the last one: looking
   for an anchor at every hit of a dense search cost more than it saved.
3. **No lowered copy for a literal search** (`NeedleFinder`): a needle
   without an ASCII letter is searched in the raw bytes; one with letters
   runs as a regular expression over the bytes read as Latin-1, ASCII
   letters folded and every other byte exact, the same rule as before. The
   bytes are read 32 KB at a time, pieces overlapping by the needle's length
   less one: a megabyte string per chunk piled up in every worker's heap and
   raised the host's peak memory by 190 MB on 12 workers.
4. **Regular expressions on small pieces.** Search and Replace All decode
   the text 32 KB of whole lines at a time (`line-pieces.ts`). A pattern
   that can never match across a line end and whose assertions read the
   same inside a longer text (`isLineBound`) first runs over the whole piece
   with the `m` flag to find the lines that hold a match; only those are
   searched line by line, with the exact semantics as before. A piece where
   most lines match is searched line by line straight away.
5. **Index workers read bytes only where an anchor falls.** `AnchorScanner`
   counts the line feeds of each four byte word with a popcount, in a loop
   of its own, and reads byte by byte only the word that holds the next
   anchor: one pass at any `maximus.indexEveryNLines`.

## Consequences

- Results do not change: on files built to break the scanners (CRLF, lines
  of several megabytes, invalid UTF-8, emoji, empty matches, anchors every
  16 lines) every hit, every `findNext` answer, every Replace All output
  byte and every anchor were compared with the previous build: identical.
- A worker trusts the anchors of the range it is given, as reads already
  did: an index that no longer matches the file on disk gives wrong line
  numbers either way.
- Speed, one worker on a 256 MB file, this change against the previous
  build: a search that finds nothing about 1.8 times faster, a rare literal
  2 times, a sparse regular expression 1.4 to 1.8 times, a regex Replace All
  with groups 2.3 times, the index scan 1.6 times; searches with a hit on
  most lines stay as they were.
- Memory, same file: the host's peak during a regex search on 12 workers
  falls from about 640 MB to 270 MB, a regex Replace All worker's from
  100 MB to 45 or 60 MB; literal searches stay at their level.

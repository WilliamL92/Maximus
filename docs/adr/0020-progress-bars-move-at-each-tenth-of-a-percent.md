# 0020: Progress bars move at each 0.1 % of the work done

- Status: Accepted (2026-12-16)
- Scope: this repo; supersedes invariant 5 of ADR 0009

## Context

Invariant 5 of ADR 0009 let a progress report through on a new per mille
or after 80 ms, depending on the operation. The index and the search also
waited 80 ms between two reports, Replace All waited 80 ms and then let
every new replacement count through, and the bars eased their width over
0.12 to 0.15 s. The bars trailed the work they showed.

A save showed its percentage as a word next to the Save button and no
bar, and an index read again after a save or a revert showed nothing at
all: on a 40 GB file, seconds without a sign of progress.

## Decision

1. **A bar moves at each new 0.1 % of the bytes done, never on a timer.**
   Workers report as they go (the index, a search and Replace All every
   4 MB a worker, a save every 16 MB written); the use case lets a report
   through only on a new per mille, and always at completion
   (`PermilleGate`, one per operation): about a thousand messages at most,
   whatever the file size. The running count of a search is a number, not
   a bar: it still streams every 80 ms (`IntervalGate`).
2. **A bar shows the value it gets**: no width animation, one decimal,
   digits of even width.
3. **A save has the bar under the toolbar**, as an open does: the bytes
   written, then the index if the file is read again, then "Done" for
   0.6 s. Save As shows the same. The bar comes only once a save lasts
   0.3 s: a quick save, as auto save makes at each pause in typing, does
   not push the text down and back up.
4. **Every index build reports on that bar**: an open, a revert or a save
   that reads the file again. A build ends its bar with its last report;
   one that stops short sends `indexing` `stopped`, and the bar goes.

## Consequences

- The bars follow the work within one worker's chunk and never wait on a
  clock; the webview gets at most about a thousand progress messages an
  operation, while workers may send the host more.
- A save under 0.3 s shows only the spinner next to the Save button, then
  the saved size.
- The README's speed table names this code: it is measured again
  (ADR 0017).

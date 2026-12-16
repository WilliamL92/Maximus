# 0014: Edits and saves that never land on the wrong text

- Status: Accepted (2026-12-10); item 8 superseded by
  [0019](0019-search-counts-hits-and-reads-them-again.md)
- Scope: this repo; extends ADR 0009

## Context

An audit of the editor (branch `audit/perf-security-stability`, merged into
the layers of ADR 0001) found ways to damage a file too large to open
anywhere else:

- a key typed during a save or a Replace All could land on the file being
  replaced, or on a line that had just moved;
- the webview names lines by number, so an edit computed before an undo, a
  revert or a reload could be applied to another line;
- a file another program rewrote after it was indexed was written over,
  with edits placed by the offsets of its old content;
- the temporary file of a rewrite took the default permissions, so a
  private file came back readable by others, and a symbolic link was
  replaced by a plain file;
- on Windows a save failed with `EPERM` for the life of the extension host
  when an index worker was terminated while it closed the file;
- Replace All ran the user's regex on the host and reindexed the whole file
  afterwards, and a search for a common byte could fill the memory.

## Decision

1. **One queue per document.** Edits, undo, redo, save, Save As, revert and
   Replace All run one at a time, in the order asked (`TaskQueue`); line
   reads wait only for the edits queued before them. Every handle on the
   file is given back before a rename and reopened after it (`FileGate`,
   `FileAccess`).
2. **An edit names the text it was made on.** The host keeps a revision,
   moved on by every change the webview did not make (undo, redo, revert,
   a reload, Replace All). `edit` and `editRange` carry the revision and the
   text the webview showed (`prev`, `expectFrom`, `expectTo`); any other is
   refused and the webview resynchronised. Events that change lines carry
   the revision and the number of edits seen (`rev`, `seen`); the webview
   takes their line count only when no edit of its own is in flight.
3. **A file changed behind our back is not written over.** Its identity
   (size, modification time, a digest of a few samples) is recorded when it
   is indexed and checked before every write. A file that only grew, a log
   being written, is saved and its new lines kept. A hot exit backup is
   applied only to the file it was made on.
4. **The temporary file changes nothing but the content.** Created with
   `O_EXCL`, owner only while it is filled, then given the file's mode and
   owner; a symbolic link is written through; a read-only file, or one that
   is not a regular file, is refused before any byte is copied. What an
   interrupted save left is swept when the file is opened again.
5. **Durability is the user's choice.** `maximus.durableSave`, off by
   default, flushes a rewritten file before it replaces the original, and
   the folder after the rename. An in-place save flushes its data, as
   before.
6. **Replace All runs in a worker**, on raw bytes for a literal, line by
   line for a regex, and returns the new file's anchors: no reindex
   follows. Nothing matched leaves the file untouched. Editing is locked
   from its first progress message, and both message kinds ask first.
7. **The index is patched after any rewrite**, lines added and removed
   included (`patchSparseIndex`); it is rebuilt only when the patch would
   degrade it or the file grew behind the host's back.
8. **Hits are capped by the machine's memory** (`hit-limit.ts`, 16 M to
   268 M): past the cap the workers stop and the count reads "N+".
9. **Workers open and close the file synchronously**, and a run of workers
   ends only once every thread is gone.

## Consequences

- An action that changes a document goes through its queue, and moves the
  revision on when it changes lines under the webview. A message that
  changes lines carries `rev` and `seen`.
- A save of a file rewritten by another program fails with a message that
  says so; the edits stay, and the user decides.
- The checks cost a few small reads per save. Benched against the refactor
  before the merge, at 2 GB the merged build opens, searches, saves and
  replaces faster (Replace All 57 s to 11 s) in a fifth of the memory; an
  in-place save takes about 5 ms more (the identity check), and the binary
  rewrite of a 200 MB file 17 % more, within the 20 % of ADR 0009 (it is
  faster at 2 GB).

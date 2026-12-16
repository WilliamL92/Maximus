---
name: extension-host
description: Use when changing what the extension host does with a file: opening and indexing, reading lines, edits and undo, search and hit navigation, Replace All, save, Save As, backups, or a message between the host and the webview. Trigger words: "index", "SparseLineIndex", "overlay", "EditOverlay", "virtual line", "undo", "save", "in place", "surgical", "Replace All", "Save As", "backup", "hot exit", "search", "hits", "HitCounts", "worker", "message", "protocol", "custom editor", "provider".
---

# Extension host: index, overlay, search, save

Layers are in the `architecture` skill, the invariants in the `performance`
skill. This is how the pieces behave.

## One file, one session

`MaximusEditorProvider.openCustomDocument` makes a `DocumentSession`: the
file's `SparseLineIndex`, its `EditOverlay`, the open `LineReader`, the last
search's `HitCounts`, and the `WebviewChannel` of the panel showing it.
`MaximusDocument` holds the session and its use cases and is VS Code's
handle: its `record(undo, redo, label)` puts an edit on VS Code's undo stack.
`resolveCustomEditor` renders the page and starts `OpenDocument` without
awaiting it, so VS Code's loading screen does not stay up while the file is
indexed.

**Every change goes through one queue.** Edits, undo, redo, save, Save As,
revert and Replace All run one at a time, in the order asked, in the
session's `TaskQueue`: a key typed during a save lands on top of the saved
file. Line reads wait for the edits queued before them (`editsApplied`),
never behind a long task. Around a rename the `FileGate` closes:
`FileAccess.release` gives back every handle on the file (reader, search
workers) and `reacquire` reopens them once the index matches the new file;
a search cut short starts over under the same request id. A reader whose
open ends after the document closed is closed at once: a closed document
holds no handle on its file.

## Opening

`OpenDocument` waits for the webview's `webviewReady` (at most 3 s: progress
sent earlier would be lost), sweeps temporary files an interrupted save
left, indexes, opens the reader, records the file's identity, applies a hot
exit backup if there is one, and posts `ready` with the line count, the
language highlight.js should use (`detect-language.ts`) and the revision.

## The index

`SparseLineIndex.offsets[k]` is the byte where line `k * step` starts
(`step` = `maximus.indexEveryNLines`, 1,000, cleaned by `sanitizeStep`).
`totalLines` counts a last line without a final line feed
(`hasTrailingLine`). `anchorOf(line)` gives the anchor and the lines to skip
from it. Each index worker counts the line feeds of its share four bytes at
a time and reads byte by byte only the word that holds the next anchor
(`AnchorScanner`, `newline-scan.ts`); it returns one anchor every
`step` lines and `mergeAnchors` joins the shares. The anchors live in
`Float64Array`s over a `SharedArrayBuffer`, never changed once installed
(ADR 0015). Workers open and close the file synchronously (see *Workers* in
the `performance` skill).

## Workers

Every scan runs on a thread of the provider's `WorkerPool` (ADR 0016), one
script for every job (`pool-worker.ts`, dispatched on `job.kind`: index,
search, Replace All). An engine hands the pool its jobs and a handler for
their messages (`pool.run`); the run settles when every job has posted its
last message (`done`, `error` or `stopped`), each after closing its files.
`stopAll` (the first hit found, the hit cap), an abort or a failure raises
the run's stop cell: every job throws `JobStopped` at its next read, and a
thread still busy 250 ms later is terminated. Threads idle for 20 s end. A
job takes its buffers from `threadBuffer`, never a new one per job.

## Virtual lines and the overlay

The webview numbers lines after the edits ("virtual" lines). `EditOverlay`
holds patches (a rewritten original line), deletions (a `LineRangeSet`: a
deleted selection of millions of lines is one range) and insertions (lines
inserted before an original line). `virtualToOrig` maps a virtual line to
its source in O(edited lines); `applyToVirtualRange` builds a window with
one read of the original lines it covers. `replaceVirtualRange` applies any
range edit (Enter, joining lines, pasting several lines) in O(size of the
edit).

## Revisions: an edit applies to the text it was made on

The session counts a revision, bumped whenever line numbers or contents
change under the webview (undo, redo, revert, a reload after a save,
Replace All). Every `edit` and `editRange` carries the revision it was
computed on, and the text the webview had (`prev`, `expectFrom`,
`expectTo`). `EditReplies.admit` refuses an edit of another revision; a
refused or failed edit bumps the revision and resynchronises the webview
(`editRangeApplied` with `resync`), so the keys typed after it are refused
too instead of landing at the wrong place. Events that change the text
carry `rev` and `seen` (edits received): the webview trusts their line
count only when it has no edit in flight.

A line longer than 64 KB reaches the webview cut, with a mark: editing it
in place is refused (its text is not all there); a range edit may still
replace or delete it whole.

Undo and redo: `UndoLog` keeps the host's order, `HistorySync` and
`SavedState` keep VS Code's modified mark true. `EditLine` records the text
shown before the edit; `EditRange` records snapshots of the overlay before
and after (O(edited lines)). After a save that moved lines, the edits
before it can no longer be undone: the webview gets an error and reloads.

## Search and hits

`RunSearch` cancels the search before it, runs `WorkerSearchEngine.count`,
streams the count every 80 ms and the progress per mille, and keeps the
`HitCounts`: the hits of each anchor block as running totals, never the
hits themselves (ADR 0019). `QueryHits` answers `queryHitsRange` for the
lines the webview shows (at most 50,000 hits an answer) and `queryHitNav`
(`first`, `last`, `next`, `prev`, `index`) through
`WorkerSearchEngine.pick`, which searches again only the blocks that hold
them. The latest question of each kind wins, and a rename stops the reads
under way (`FileRead`, `session.hitReads`). The counts belong to one index
`generation`: after a save or a reload, `FileAccess` runs again a search
the webview still shows, under its request id. A search runs on the file
on disk, not on unsaved edits.

Each search worker receives the index anchors of its range
(`lineMarksWithin`, views of shared memory) and numbers its hits from the
last anchor before them (`LineCursor`). A literal is found by memmem, or
with ASCII letters folded by a regular expression over a Latin-1 view of the
bytes (`NeedleFinder`); a regex runs on 32 KB of decoded lines at a time,
first over the whole piece when it cannot cross a line end (`isLineBound`,
`RegexLines`), line by line where most lines match.

`FindNext` answers Ctrl+D past the lines the webview holds (`findNext`,
`cancelFindNext`, answered by `nextMatch`): `WorkerMatchFinder` runs the
search workers in their first hit mode, then each hit is checked on its
line as edited (`origToVirtual`, the patch or the disk line), so a deleted
or changed line never yields a match. A hit on a deleted line or on a line
too long to be shown makes it resume past the deleted range or the line, in
one worker round. One at a time; a new one stops the
one before. It never waits in the queue, and its waits for the edits and
the gate end on abort: `FileAccess.release`, called from a queued save,
awaits it.

`CopyText` copies the lines the webview does not hold (`copy`, answered by
`copied`). It is queued: the edits sent before it are applied, and no save
closes the file during the read. It reads 4096 lines at a time, edits
applied, up to `maxClipboardLength`, and writes through the `Clipboard`
port (`vscode.env.clipboard`); it refuses text past the mark of a cut line
(`cutLine`), more than the limit (`tooLarge`), or a request made before a
change the webview has not seen (`stale`, `rev` moved).

## Saving

`SaveDocument` runs in the queue:

1. **`DiskCheck`** compares the file with the identity recorded when it was
   indexed (size, modification time, a digest of a few samples): a file
   another program rewrote is never written over (`changedOnDisk`); a file
   that only grew (a log) is saved and its new lines kept.
2. **`FsOverlayWriter.save`** plans byte edits (`plan-edits.ts`, every line
   keeps its own terminator, inserted lines take their neighbour's), then:
   - **in place** when every edit keeps its byte length: the bytes are
     written over the old ones and flushed. No rename, the index holds;
   - **a rewrite** otherwise: `EditedCopy` copies the untouched bytes with
     two 16 MB buffers taking turns and writes the edits between them into
     a temporary file (`temp-file.ts`), which gets the file's mode and owner
     and replaces it. A symbolic link is written through, a read-only file
     is refused. `maximus.durableSave` flushes the copy before the rename
     and the folder after it;
   - **a rewrite on a clone** where the file system clones (APFS, btrfs,
     XFS; never on Windows, for Save As or a file of another owner or
     group): `cloneTemp` makes the temporary file share the file's blocks,
     `EditedCopy` writes only from the first edit on, and the clone is cut
     to the new size before the same rename (ADR 0018). Elsewhere the clone
     fails at once and the plain copy runs.
3. The reader is released for the rename only, then **the index is
   patched** (`patchSparseIndex`, lines added and removed included); it is
   rebuilt only when the patch would degrade it or the file grew behind the
   host's back (the revision is bumped then).

The webview follows it on the bar under the toolbar: `saveProgress` at each
new per mille of the bytes written, then the `indexing` reports of a
rebuild, then `saved`. Every index build reports there, a revert's too,
and sends `indexing` `stopped` if it fails (ADR 0020).

On failure: `saveError`, the edits kept, the reader reopened, and the error
rethrown so VS Code keeps the file dirty. A save that succeeded but whose
file cannot be read back empties the index and tells the user to reopen it.

## Replace All

`ReplaceAll` asks first (`VscodeReplaceConfirmation`, a modal dialog, for
both message kinds) and refuses while edits are unsaved. Then the replace
worker reads the file and writes a temporary file: a literal on raw bytes
(`LiteralReplacer`, unmatched bytes copied as they are), a regex line by
line as `String#replace` would (`RegexReplacer`, decoded 32 KB at a time,
its template read once by `compileReplacement`; a line over 256 MB is
refused). The worker finds the new file's anchors as it writes, so the
index is installed without a scan. Nothing matched: the file is not touched.
The webview locks editing from the first progress message.

## Save As, backup, revert

Save As is the same binary copy as a save, written to the new path, with
the same messages: `saveStart`, `saveProgress`, then `saved` under a new
revision, the document going back to its own file.
`backupCustomDocument` writes the overlay and the file's identity as JSON
next to VS Code's backups (hot exit); reopening applies it only to the very
file it was made on. Revert drops the overlay and reads the file again when
it changed on disk; the webview reloads.

## Adding a message

1. Its shape in `src/protocol/WebviewRequest.ts` or `HostEvent.ts`.
2. Its parser in `router/parse-request.ts` and its handler in
   `WebviewRouter`, with tests for a valid and an invalid message.
3. A use case for what it does; the webview side in the same commit.

## Known limits (behaviour kept as it was)

- Past 64 KB a line is shown cut, with a mark; it can be replaced or
  deleted whole, not edited in place.
- A regex search reads a line whole up to 64 MB; a longer line is searched
  in pieces, and a match across a cut is missed.
- A search runs on the file on disk: unsaved edits are not searched.
- The `maximus.autoOpenThresholdMB` and `maximus.maxHitsInWebview` settings
  are declared but read by nothing.

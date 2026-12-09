---
name: extension-host
description: Use when changing what the extension host does with a file: opening and indexing, reading lines, edits and undo, search and hit navigation, Replace All, save, Save As, backups, or a message between the host and the webview. Trigger words: "index", "SparseLineIndex", "overlay", "EditOverlay", "virtual line", "undo", "save", "in place", "surgical", "Replace All", "Save As", "backup", "hot exit", "search", "hits", "HitStore", "worker", "message", "protocol", "custom editor", "provider".
---

# Extension host: index, overlay, search, save

Layers are in the `architecture` skill, the invariants in the `performance`
skill. This is how the pieces behave.

## One file, one session

`MaximusEditorProvider.openCustomDocument` makes a `DocumentSession`: the
file's `SparseLineIndex`, its `EditOverlay`, the open `LineReader`, the last
search's `HitStore`, and the `WebviewChannel` of the panel showing it.
`MaximusDocument` holds the session and its use cases and is VS Code's
handle: its `record(undo, redo, label)` puts an edit on VS Code's undo stack.
`resolveCustomEditor` renders the page and starts `OpenDocument` without
awaiting it, so VS Code's loading screen does not stay up while the file is
indexed.

## Opening

`OpenDocument` waits for the webview's `webviewReady` (at most 3 s: progress
sent earlier would be lost), sweeps temporary files an interrupted save
left, indexes, opens the reader, and posts `ready` with the line count and
the language highlight.js should use (`detect-language.ts`).

## The index

`SparseLineIndex.offsets[k]` is the byte where line `k * step` starts
(`step` = `maximus.indexEveryNLines`, 1,000). `totalLines` counts a last line
without a final line feed (`hasTrailingLine`). `anchorOf(line)` gives the
anchor and the lines to skip from it. Workers report every line start of
their range; `mergeLineStarts` keeps one per step.

## Virtual lines and the overlay

The webview numbers lines after the edits ("virtual" lines). `EditOverlay`
holds patches (a rewritten original line), deletions and insertions (lines
inserted before an original line, by offset); `interestingLines()` lists the
original lines where the numbering moves. `virtualToOrig` maps a virtual line
to its source in O(edited lines); `applyToVirtualRange` builds a window with
one read of the original lines it covers. `replaceVirtualRange` applies any
range edit (typing Enter, joining lines, pasting several lines).

Undo: `EditLine` records the text shown before the edit; `EditRange` records
snapshots of the overlay before and after (O(edited lines)). A failed range
edit restores the snapshot.

## Search and hits

`RunSearch` cancels the search before it, runs `WorkerSearchEngine`, streams
the count every 80 ms and the progress per mille, and keeps the sealed
`HitStore`. The webview never receives all hits: it asks `queryHitsRange`
for the lines it shows and `queryHitNav` (`first`, `last`, `next`, `prev`,
`index`) to move between them.

## Saving

`SaveDocument` closes the reader (the file may be renamed over), then
`FsOverlayWriter.save`:

1. **In place** when the overlay holds only patches whose bytes keep their
   length: `pwrite` of those lines. The index holds.
2. **Surgical rewrite** otherwise: a temporary file gets the untouched bytes
   copied in 16 MB blocks and the edited lines written between them, then
   replaces the file. When no line was added, removed or split, it returns
   byte `shifts` and the index is patched (`patchSparseIndex`); otherwise
   the index is rebuilt.

Then the overlay is reset, the reader reopened, and `saved` posted. On
failure: `saveError`, the reader reopened, the edits kept, and the error
rethrown so VS Code keeps the file dirty.

## Replace All

`ReplaceAll` asks first (`VscodeReplaceConfirmation`, a modal dialog),
refuses while edits are unsaved, then `StreamReplaceWriter` streams the file
line by line through the matcher into a temporary file, closes the reader
before the rename, and the file is indexed again (`replaceStage`).

## Save As, backup, revert

`StreamCopyWriter` writes the file with its edits to the new path.
`backupCustomDocument` writes the overlay's snapshot as JSON next to VS
Code's backups (hot exit). Revert drops the overlay.

## Adding a message

1. Its shape in `src/protocol/WebviewRequest.ts` or `HostEvent.ts`.
2. Its parser in `router/parse-request.ts` and its handler in
   `WebviewRouter`, with tests for a valid and an invalid message.
3. A use case for what it does; the webview side in the same commit.

## Known limits (behaviour kept as it was)

- A line longer than 256 KiB is read in pieces; past 64 KiB a line is shown
  truncated with a mark.
- Save As writes line feeds only and ends the file with one.
- In a file ending without a line feed, a line inserted after the last line
  joins it on save.
- A regex match that straddles two 4 MB chunks can miss a multibyte
  character at the boundary.
- Revert clears the edits but leaves the lines on screen until they are
  read again.
- A confirmed Replace All does not lock editing (neither side refuses an
  edit while the file is rewritten); only one queued during indexing shows
  the lock banner.
- The `maximus.autoOpenThresholdMB` and `maximus.maxHitsInWebview` settings
  are declared but read by nothing.

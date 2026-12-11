# 0018: A rewrite clones the file where the file system can

- Status: Accepted (2026-12-11)
- Scope: this repo

## Context

A save that changes a line's byte length rewrites the whole file into a
temporary file renamed over it (ADR 0014): minutes for tens of GB, even
for one line near the end. Writing the end of the file in place, shifted,
would be fast but not safe: a crash halfway leaves a file no program can
read back, and the rename is what makes a save all or nothing.

APFS (macOS), btrfs and XFS can clone a file: the copy shares the
original's blocks, made at once whatever the size, and only what is then
written takes new room. ext4 and NTFS cannot, nor can Node on Windows.

## Decision

1. **A save tries a clone first** (`clone-temp.ts`): `copyFile` with
   `COPYFILE_FICLONE_FORCE` and `COPYFILE_EXCL` into the usual temporary
   name. It fails at once where the file system cannot clone, leaving
   nothing, and the save copies as before.
2. **Only what follows the first edit is written** into the clone
   (`EditedCopy` from that offset, at explicit positions), then the clone
   is cut to the new size and renamed over the file as before: a crash
   still leaves the old file or the new one.
3. **Only for a file of our own**, on POSIX: the clone gets the file's
   mode at once, which keeps the same readers only when its owner and
   group are ours. Otherwise, and for Save As, the copy runs as before.
4. **The clone must be of the file being read**: the path must name the
   open file before and after the clone, and the clone is opened without
   following a link and checked to be the plain file made.

## Consequences

- On a file system that clones, saving a change near the end of a 10 GB
  file writes megabytes, not 10 GB; a change at the start costs what it
  did. Elsewhere nothing changes: one failed call, under a millisecond.
- Not measured on a cloning file system: the machine of the README table
  runs ext4. Tested by saving the same edits with a clone simulated by a
  copy and without one (`FsOverlayWriter.test.ts`, identical bytes and
  outcome), and through the real call, which falls back here.

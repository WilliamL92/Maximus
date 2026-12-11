import { constants, Stats } from "node:fs";
import { copyFile, FileHandle, open, stat } from "node:fs/promises";
import { discardTemp } from "./temp-file";
import { tempPathFor, trackTemp, untrackTemp } from "./temp-path";
import { WriteTarget } from "./write-target";

interface ClonedTemp {
  tempPath: string;
  file: FileHandle;
}

export type TempCloner = (target: WriteTarget, source: FileHandle) => Promise<ClonedTemp | null>;

function isOurs(target: WriteTarget): boolean {
  const owner = target.stat;
  return owner !== null && owner.uid === process.getuid?.() && owner.gid === process.getgid?.();
}

/** True while `path` names the file open as `reading`. */
async function names(path: string, reading: Stats): Promise<boolean> {
  try {
    const current = await stat(path);
    return current.dev === reading.dev && current.ino === reading.ino;
  } catch {
    return false;
  }
}

/** Opened without following a link, and only if it is the plain file the
 *  copy made. */
async function openClone(tempPath: string): Promise<FileHandle | undefined> {
  let file: FileHandle | undefined;
  try {
    file = await open(tempPath, constants.O_RDWR | constants.O_NOFOLLOW);
    const made = await file.stat();
    if (made.isFile() && made.nlink === 1 && made.uid === process.getuid?.()) return file;
  } catch {
    // Gone or replaced: the plain copy takes over.
  }
  await file?.close().catch(() => undefined);
  return undefined;
}

/** A temporary file that shares the file's blocks, where the file system
 *  can clone (APFS, btrfs, XFS): made at once whatever the size, and only
 *  what the save rewrites takes new room. Null elsewhere, and for a file
 *  that is not ours: a clone gets the file's mode at once, which keeps the
 *  same readers only when its owner and group are ours. The clone is made
 *  by path, so the path must name the file being read before and after. */
export async function cloneTemp(target: WriteTarget, source: FileHandle): Promise<ClonedTemp | null> {
  if (process.platform === "win32" || !isOurs(target)) return null;
  const reading = await source.stat();
  if (!(await names(target.path, reading))) return null;
  const tempPath = tempPathFor(target.path);
  trackTemp(tempPath);
  try {
    await copyFile(target.path, tempPath, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE_FORCE);
  } catch {
    // No clone here: the copy fails before anything is created.
    untrackTemp(tempPath);
    return null;
  }
  const file = (await names(target.path, reading)) ? await openClone(tempPath) : undefined;
  if (file) return { tempPath, file };
  await discardTemp(tempPath);
  return null;
}

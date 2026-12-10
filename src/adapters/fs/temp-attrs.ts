import { fchmodSync, fchownSync, fstatSync } from "node:fs";
import { FileHandle } from "node:fs/promises";
import { WriteTarget } from "./write-target";

/** What a temporary file needs so that the rename changes nothing but the
 *  content. Plain data: it crosses into a worker as it is. */
export interface TempAttrs {
  /** The permission bits of the replaced file; null for a new file. */
  mode: number | null;
  uid: number;
  gid: number;
}

export function tempAttrsFor(target: WriteTarget): TempAttrs {
  if (!target.stat) return { mode: null, uid: -1, gid: -1 };
  return { mode: target.stat.mode & 0o7777, uid: target.stat.uid, gid: target.stat.gid };
}

/** Owner only while it is filled when it replaces a file, so it is never
 *  more readable than that file; the usual default for a new one. */
export function tempCreateMode(attrs: TempAttrs): number {
  return attrs.mode === null ? 0o666 : 0o600;
}

/** When the group could not be kept, its bits would apply to another
 *  group: they are narrowed to what others already had. */
function finalMode(mode: number, groupKept: boolean): number {
  if (groupKept) return mode;
  const other = mode & 0o007;
  return (mode & ~0o070 & ~0o2000) | (mode & 0o070 & (other << 3));
}

interface Owner {
  uid: number;
  gid: number;
}

/** False only when the group could not be given back. */
async function keepOwner(file: FileHandle, attrs: TempAttrs): Promise<boolean> {
  let current: Owner;
  try {
    current = await file.stat();
  } catch {
    return true;
  }
  if (current.uid === attrs.uid && current.gid === attrs.gid) return true;
  try {
    await file.chown(attrs.uid, attrs.gid);
    return true;
  } catch {
    // Not the owner's to give: the group alone, then.
  }
  try {
    if (current.gid !== attrs.gid) await file.chown(-1, attrs.gid);
    return true;
  } catch {
    return false;
  }
}

/** Gives a temporary file the owner, group and mode of the file it will
 *  replace. Best effort: file systems without POSIX permissions ignore it. */
export async function applyTempAttrs(file: FileHandle, attrs: TempAttrs): Promise<void> {
  if (attrs.mode === null || process.platform === "win32") return;
  const groupKept = await keepOwner(file, attrs);
  await file.chmod(finalMode(attrs.mode, groupKept)).catch(() => undefined);
}

function keepOwnerSync(descriptor: number, attrs: TempAttrs): boolean {
  let current: Owner;
  try {
    current = fstatSync(descriptor);
  } catch {
    return true;
  }
  if (current.uid === attrs.uid && current.gid === attrs.gid) return true;
  try {
    fchownSync(descriptor, attrs.uid, attrs.gid);
    return true;
  } catch {
    // Not the owner's to give: the group alone, then.
  }
  try {
    if (current.gid !== attrs.gid) fchownSync(descriptor, -1, attrs.gid);
    return true;
  } catch {
    return false;
  }
}

/** `applyTempAttrs` for a worker thread, which works synchronously. */
export function applyTempAttrsSync(descriptor: number, attrs: TempAttrs): void {
  if (attrs.mode === null || process.platform === "win32") return;
  const groupKept = keepOwnerSync(descriptor, attrs);
  try {
    fchmodSync(descriptor, finalMode(attrs.mode, groupKept));
  } catch {
    // Not supported here: the file keeps its owner only creation mode.
  }
}

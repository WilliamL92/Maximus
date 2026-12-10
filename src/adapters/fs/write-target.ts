import { constants, Stats } from "node:fs";
import { access, lstat, realpath, stat } from "node:fs/promises";
import { MaximusError } from "../../domain/errors/MaximusError";

export interface WriteTarget {
  /** Where the bytes go: a symlink in last position is resolved. */
  path: string;
  /** The existing file, or null when there is none yet. */
  stat: Stats | null;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

/** Where a save must write. Only a symlink in last position is resolved:
 *  renaming over the link would turn it into a plain file and leave its
 *  target untouched. Any other path stays as it is. */
export async function resolveWriteTarget(filePath: string): Promise<WriteTarget> {
  let target: string;
  try {
    const link = await lstat(filePath);
    if (!link.isSymbolicLink()) return { path: filePath, stat: link };
    target = await realpath(filePath);
  } catch (error) {
    if (isMissing(error)) return { path: filePath, stat: null };
    throw error;
  }
  try {
    return { path: target, stat: await stat(target) };
  } catch (error) {
    if (isMissing(error)) return { path: target, stat: null };
    throw error;
  }
}

/** Refuses anything but a regular file: a device, a pipe, a folder. */
export function assertRegularFile(target: WriteTarget): void {
  if (target.stat && !target.stat.isFile()) {
    throw new MaximusError("notRegularFile", "Not a regular file: refusing to overwrite it.");
  }
}

/** Fails before any byte is copied: otherwise a read-only file would be
 *  replaced anyway on POSIX (a rename only needs the folder writable), and
 *  on Windows the failure would show only after the whole rewrite. */
export async function assertReplaceable(target: WriteTarget): Promise<void> {
  if (!target.stat) return;
  assertRegularFile(target);
  await access(target.path, constants.W_OK);
}

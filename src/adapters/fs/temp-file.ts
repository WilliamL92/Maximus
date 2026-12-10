import { FileHandle, open, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { safeRename } from "./safe-rename";
import { applyTempAttrs, tempAttrsFor, tempCreateMode } from "./temp-attrs";
import { tempPathFor, trackTemp, untrackTemp } from "./temp-path";
import { WriteTarget } from "./write-target";

/** Creates the temporary file for `target`, exclusively, open for writing
 *  and tracked as live until committed or discarded. */
export async function createTemp(target: WriteTarget): Promise<{ tempPath: string; file: FileHandle }> {
  const attrs = tempAttrsFor(target);
  const tempPath = tempPathFor(target.path);
  trackTemp(tempPath);
  let file: FileHandle;
  try {
    // 'wx' = O_CREAT | O_EXCL: a pre-existing file or link makes it fail.
    file = await open(tempPath, "wx", tempCreateMode(attrs));
  } catch (error) {
    untrackTemp(tempPath);
    throw error;
  }
  try {
    await applyTempAttrs(file, attrs);
  } catch (error) {
    await file.close().catch(() => undefined);
    await discardTemp(tempPath);
    throw error;
  }
  return { tempPath, file };
}

/** Renames a written and closed temporary file over its target; on failure
 *  it is removed. `durable` then records the rename itself on stable
 *  storage, where the platform allows it. */
export async function commitTemp(tempPath: string, targetPath: string, durable: boolean): Promise<void> {
  try {
    await safeRename(tempPath, targetPath);
  } catch (error) {
    await discardTemp(tempPath);
    throw error;
  }
  untrackTemp(tempPath);
  if (durable) await syncFolder(dirname(targetPath));
}

/** Removes a temporary file, on every error path. Never throws. */
export async function discardTemp(tempPath: string): Promise<void> {
  await unlink(tempPath).catch(() => undefined);
  untrackTemp(tempPath);
}

/** An fsync of the folder, so the rename survives a power cut. Windows
 *  cannot open a folder for it (and NTFS journals the rename); elsewhere it
 *  is best effort, some network file systems refuse. */
async function syncFolder(folder: string): Promise<void> {
  if (process.platform === "win32") return;
  let handle: FileHandle | undefined;
  try {
    handle = await open(folder, "r");
    await handle.sync();
  } catch {
    // Best effort.
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

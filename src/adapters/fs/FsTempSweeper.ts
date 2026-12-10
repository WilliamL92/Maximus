import { lstat, readdir, realpath, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { TempSweeper } from "../../application/ports/HostServices";
import { isLiveTemp, tempNamePattern } from "./temp-path";

/** A leftover younger than this may belong to a save running in another
 *  window: it is left alone and looked at again later. */
const minOrphanAgeMs = 30_000;

/** Deletes the temporary files an interrupted save (crash, power cut,
 *  killed extension host) left next to the file, conservatively: only the
 *  exact names saves give, never one this process is writing, never one
 *  touched in the last 30 s. The file's real path is swept too. */
export class FsTempSweeper implements TempSweeper {
  async sweep(filePath: string, now = Date.now()): Promise<number> {
    const paths = new Set([filePath]);
    await realpath(filePath).then((real) => paths.add(real), () => undefined);
    let deferred = 0;
    for (const path of paths) deferred += await sweepNextTo(path, now);
    return deferred > 0 ? minOrphanAgeMs + 1000 : 0;
  }
}

/** Returns how many leftovers were too recent to delete. */
async function sweepNextTo(filePath: string, now: number): Promise<number> {
  const folder = dirname(filePath);
  const pattern = tempNamePattern(basename(filePath));
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    return 0;
  }
  let deferred = 0;
  for (const name of names.filter((entry) => pattern.test(entry))) {
    const path = join(folder, name);
    if (isLiveTemp(path)) continue;
    try {
      const entry = await lstat(path);
      if (!entry.isFile()) continue;
      if (now - entry.mtimeMs < minOrphanAgeMs) deferred++;
      else await unlink(path);
    } catch {
      // Raced with someone else deleting it: fine.
    }
  }
  return deferred;
}

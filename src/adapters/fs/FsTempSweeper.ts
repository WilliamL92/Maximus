import { readdir, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { TempSweeper } from "../../application/ports/HostServices";
import { tempMarker } from "./temp-path";

/** Deletes the temporary files an interrupted save left next to the file;
 *  best effort, silent. */
export class FsTempSweeper implements TempSweeper {
  async sweep(filePath: string): Promise<void> {
    try {
      const folder = dirname(filePath);
      const prefix = basename(filePath) + tempMarker;
      const entries = await readdir(folder);
      await Promise.all(
        entries.filter((entry) => entry.startsWith(prefix)).map((entry) => unlink(join(folder, entry)).catch(() => undefined)),
      );
    } catch {
      // A folder we cannot list has nothing of ours to clean.
    }
  }
}

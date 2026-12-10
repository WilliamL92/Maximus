import { rename } from "node:fs/promises";

/** On Windows other programs (antivirus, indexer, sync) hold a file briefly,
 *  for seconds after a large write. Elsewhere only EBUSY is transient. */
const windowsDelaysMs = [25, 50, 100, 200, 400, 800, 1500, 2000, 2500, 2500];
const busyDelaysMs = [50, 100, 200, 400, 800, 1500];

/** Renames `from` over `to`, retrying while the failure is transient. */
export async function safeRename(from: string, to: string, platform: NodeJS.Platform = process.platform): Promise<void> {
  const isWindows = platform === "win32";
  const delays = isWindows ? windowsDelaysMs : busyDelaysMs;
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const transient = code === "EBUSY" || (isWindows && (code === "EPERM" || code === "EACCES"));
      if (!transient || attempt >= delays.length) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}

import { rename } from "node:fs/promises";

const retryDelaysMs = [50, 100, 200, 400, 800, 1500];
const transientCodes = new Set(["EPERM", "EBUSY", "EACCES"]);

function isTransient(error: unknown): boolean {
  return typeof error === "object" && error !== null && transientCodes.has(String((error as { code?: unknown }).code));
}

/** Renames `from` over `to`, retrying on Windows, where an antivirus, the
 *  search indexer or a sync client briefly holds the file open. */
export async function safeRename(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (!isTransient(error) || attempt === retryDelaysMs.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
    }
  }
}

import { open } from "node:fs/promises";
import { PlannedEdit } from "../../domain/save/planned-edit";
import { writeFully } from "./full-io";

/** The fast path: every edit is one line's text of the same byte length,
 *  so the bytes are written over the old ones. No copy, no rename, the
 *  index stays exact: a few milliseconds whatever the file size. */
export async function writeInPlace(filePath: string, edits: readonly PlannedEdit[]): Promise<void> {
  const file = await open(filePath, "r+");
  try {
    for (const edit of edits) if (edit.data.length > 0) await writeFully(file, edit.data, edit.start);
    // The size does not change: flushing the data is enough, about half
    // the cost of a full fsync on a journaling file system.
    await file.datasync();
  } finally {
    await file.close();
  }
}

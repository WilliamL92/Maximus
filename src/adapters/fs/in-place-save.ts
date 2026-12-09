import { FileHandle, open } from "node:fs/promises";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { offsetOfLine } from "./line-offsets";

interface PlannedWrite {
  offset: number;
  bytes: Buffer;
}

/** The byte range a line's text takes, line feed and carriage return
 *  excluded. The last line keeps its range to the end of the file. */
async function contentRange(file: FileHandle, index: SparseLineIndex, line: number): Promise<{ start: number; end: number }> {
  const start = await offsetOfLine(index, line, file);
  const isLast = line + 1 >= index.totalLines;
  let end = isLast ? index.eofOffset : (await offsetOfLine(index, line + 1, file)) - 1;
  if (end > start) {
    const probe = Buffer.alloc(1);
    await file.read(probe, 0, 1, end - 1);
    if (probe[0] === 0x0d) end--;
  }
  return { start, end };
}

/** Every rewritten line keeps its exact byte length, or null. */
async function planWrites(filePath: string, patches: Array<[number, string]>, index: SparseLineIndex): Promise<PlannedWrite[] | null> {
  const file = await open(filePath, "r");
  try {
    const planned: PlannedWrite[] = [];
    for (const [line, content] of patches) {
      if (line < 0 || line >= index.totalLines) return null;
      const { start, end } = await contentRange(file, index, line);
      const bytes = Buffer.from(content, "utf8");
      if (bytes.length !== end - start) return null;
      planned.push({ offset: start, bytes });
    }
    return planned;
  } finally {
    await file.close();
  }
}

/** The fast path: when edits only rewrite lines with text of the same byte
 *  length, the new bytes go straight into the file. No copy, no byte moves,
 *  so the index stays valid. False, with nothing written, otherwise. */
export async function saveInPlace(
  filePath: string,
  overlay: EditOverlay,
  index: SparseLineIndex,
  onProgress: (done: number, total: number) => void,
): Promise<boolean> {
  if (!overlay.hasOnlyPatches()) return false;
  const planned = await planWrites(filePath, overlay.snapshot().patches, index);
  if (!planned) return false;
  const file = await open(filePath, "r+");
  try {
    for (const { offset, bytes } of planned) await file.write(bytes, 0, bytes.length, offset);
    await file.sync();
    onProgress(index.totalBytes, index.totalBytes);
  } finally {
    await file.close();
  }
  return true;
}

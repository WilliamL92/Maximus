import { FileHandle, open, stat, unlink } from "node:fs/promises";
import { ByteShift } from "../../domain/index/patch-sparse-index";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { OverlaySnapshot } from "../../domain/overlay/EditOverlay";
import {
  ByteEdit,
  insertedLinesText,
  keepsLineFeeds,
  orderEdits,
  patchedLineText,
  shiftsOf,
} from "../../domain/save/byte-edits";
import { ByteCopier } from "./byte-copy";
import { offsetOfLine } from "./line-offsets";
import { safeRename } from "./safe-rename";
import { tempPathFor } from "./temp-path";

const noBytes = new Uint8Array(0);

async function lineSpan(file: FileHandle, index: SparseLineIndex, line: number): Promise<{ start: number; end: number }> {
  const start = line >= index.totalLines ? index.eofOffset : await offsetOfLine(index, line, file);
  const end = line + 1 >= index.totalLines ? index.eofOffset : await offsetOfLine(index, line + 1, file);
  return { start, end };
}

/** Each edit as the original byte range it replaces. A deleted line drops
 *  its patch; lines inserted before a line go in front of it. */
async function byteEdits(file: FileHandle, index: SparseLineIndex, edits: OverlaySnapshot): Promise<ByteEdit[]> {
  const deleted = new Set(edits.deletions);
  const out: ByteEdit[] = [];
  for (const [line, content] of [...edits.patches].sort(([a], [b]) => a - b)) {
    if (deleted.has(line)) continue;
    const { start, end } = await lineSpan(file, index, line);
    const isBareLast = line === index.totalLines - 1 && index.hasTrailingLine;
    out.push({ origStart: start, origEnd: end, replacement: Buffer.from(patchedLineText(content, isBareLast), "utf8") });
  }
  for (const line of [...deleted].sort((a, b) => a - b)) {
    if (line < 0 || line >= index.totalLines) continue;
    const { start, end } = await lineSpan(file, index, line);
    out.push({ origStart: start, origEnd: end, replacement: noBytes });
  }
  for (const [line, lines] of [...edits.insertions].sort(([a], [b]) => a - b)) {
    const at = line >= index.totalLines ? index.eofOffset : await offsetOfLine(index, line, file);
    out.push({ origStart: at, origEnd: at, replacement: Buffer.from(insertedLinesText(lines), "utf8") });
  }
  return orderEdits(out);
}

async function writeEdited(target: FileHandle, edits: ByteEdit[], copier: ByteCopier, totalBytes: number): Promise<void> {
  let cursor = 0;
  for (const edit of edits) {
    if (edit.origStart > cursor) await copier.copy(cursor, edit.origStart);
    if (edit.replacement.length > 0) await target.write(edit.replacement);
    if (edit.origEnd > cursor) cursor = edit.origEnd;
  }
  if (cursor < totalBytes) await copier.copy(cursor, totalBytes);
}

/** The general save: a binary copy of the file into a temporary file with
 *  only the edited ranges replaced, then a rename over the original.
 *  Returns how offsets moved when every line feed stayed (the index is
 *  then shifted, not rebuilt), or null. */
export async function rewriteFile(
  filePath: string,
  edits: OverlaySnapshot,
  index: SparseLineIndex,
  onProgress: (done: number, total: number) => void,
): Promise<ByteShift[] | null> {
  const { size: totalBytes } = await stat(filePath);
  const temp = tempPathFor(filePath);
  const source = await open(filePath, "r");
  let sourceOpen = true;
  try {
    const ordered = await byteEdits(source, index, edits);
    const target = await open(temp, "wx");
    try {
      const copier = new ByteCopier(source, target, { total: totalBytes, report: onProgress });
      await writeEdited(target, ordered, copier, totalBytes);
      onProgress(totalBytes, totalBytes);
    } finally {
      await target.close();
    }
    // Windows refuses to rename over a file that is still open.
    await source.close();
    sourceOpen = false;
    await safeRename(temp, filePath);
    return keepsLineFeeds(edits) ? shiftsOf(ordered) : null;
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  } finally {
    if (sourceOpen) await source.close();
  }
}

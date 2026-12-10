import { FileHandle, open } from "node:fs/promises";
import { OverlayWriter, SaveOptions, SaveOutcome } from "../../application/ports/DocumentWriters";
import { MaximusError } from "../../domain/errors/MaximusError";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { canWriteInPlace, PlannedEdit, shiftsOf } from "../../domain/save/planned-edit";
import { EditedCopy } from "./EditedCopy";
import { writeInPlace } from "./in-place-save";
import { EditPlanner } from "./plan-edits";
import { commitTemp, createTemp, discardTemp } from "./temp-file";
import { assertRegularFile, assertReplaceable, resolveWriteTarget, WriteTarget } from "./write-target";

interface Rewrite {
  source: { file: FileHandle; size: number; release(): Promise<void> };
  target: WriteTarget;
  edits: readonly PlannedEdit[];
  expectedSize: number;
}

/** Saves the edits: over the old bytes when nothing has to move, else by a
 *  binary copy into a temporary file renamed over the file (or written to
 *  `destination`, for Save As). Every line keeps its terminator. */
export class FsOverlayWriter implements OverlayWriter {
  async save(filePath: string, overlay: EditOverlay, index: SparseLineIndex, options: SaveOptions): Promise<SaveOutcome> {
    const saveAs = options.destination !== undefined;
    if (!saveAs && !overlay.isDirty()) return unchanged(index);
    const sourceTarget = await resolveWriteTarget(filePath);
    const file = await open(sourceTarget.path, "r");
    let closed: Promise<void> | null = null;
    const release = (): Promise<void> => (closed ??= file.close().catch(() => undefined));
    try {
      const size = (await file.stat()).size;
      if (size < index.eofOffset) {
        throw new MaximusError("truncatedOnDisk", "The file was truncated on disk since it was opened. Reopen it before saving.");
      }
      const edits = await new EditPlanner(overlay, index, file).plan();
      if (!saveAs && canWriteInPlace(edits)) {
        // Opening the file for writing is the permission check here.
        assertRegularFile(sourceTarget);
        await release();
        await writeInPlace(sourceTarget.path, edits);
        options.onProgress?.(index.totalBytes, index.totalBytes);
        return { inPlace: true, shifts: [], newSize: size, endsWithNewline: !index.hasTrailingLine };
      }
      const target = options.destination !== undefined ? await resolveWriteTarget(options.destination) : sourceTarget;
      await assertReplaceable(target);
      const { shifts, expectedSize } = shiftsOf(edits, size);
      const lastByte = await rewrite({ source: { file, size, release }, target, edits, expectedSize }, options);
      // A file that grew behind our back: the copy kept the new tail, but
      // the index knows nothing of it.
      const patchable = size === index.eofOffset;
      return { inPlace: false, shifts: patchable ? shifts : null, newSize: expectedSize, endsWithNewline: endsWithNewline(expectedSize, lastByte, index) };
    } finally {
      await release();
    }
  }
}

function unchanged(index: SparseLineIndex): SaveOutcome {
  return { inPlace: false, shifts: [], newSize: index.eofOffset, endsWithNewline: !index.hasTrailingLine };
}

function endsWithNewline(size: number, lastByte: number, index: SparseLineIndex): boolean {
  if (size === 0) return false;
  return lastByte >= 0 ? lastByte === 0x0a : !index.hasTrailingLine;
}

/** Writes the temporary file, then renames it over the target once every
 *  handle on the file is released. Returns the last byte written. */
async function rewrite(job: Rewrite, options: SaveOptions): Promise<number> {
  const { tempPath, file: temp } = await createTemp(job.target);
  let tempOpen = true;
  try {
    const copy = new EditedCopy({ source: job.source.file, target: temp }, job.edits, job.source.size);
    const lastByte = await copy.run(options.onProgress);
    // On request the bytes reach stable storage BEFORE the rename makes
    // them the file: a power cut then never leaves a truncated or zero
    // filled file in place of both the old and the new content.
    if (options.durable) await temp.datasync();
    if ((await temp.stat()).size !== job.expectedSize) {
      throw new MaximusError("incompleteWrite", "The file could not be written completely (disk full?). The original file is unchanged.");
    }
    await temp.close();
    tempOpen = false;
    await options.beforeCommit?.();
    // Windows refuses to rename over a file that is still open.
    await job.source.release();
    await commitTemp(tempPath, job.target.path, options.durable === true);
    return lastByte;
  } catch (error) {
    if (tempOpen) await temp.close().catch(() => undefined);
    await discardTemp(tempPath);
    throw error;
  }
}

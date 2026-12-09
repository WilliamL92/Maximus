import { stat } from "node:fs/promises";
import { ByteProgress, OverlayWriter, SaveOutcome } from "../../application/ports/DocumentWriters";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { saveInPlace } from "./in-place-save";
import { rewriteFile } from "./surgical-rewrite";

/** Saves the edits in place when no byte has to move, by a binary rewrite
 *  otherwise. */
export class FsOverlayWriter implements OverlayWriter {
  async save(filePath: string, overlay: EditOverlay, index: SparseLineIndex, onProgress: ByteProgress): Promise<SaveOutcome> {
    if (!overlay.isDirty()) return { inPlace: false, shifts: [] };
    if (await saveInPlace(filePath, overlay, index, onProgress)) return { inPlace: true, shifts: [] };
    return { inPlace: false, shifts: await rewriteFile(filePath, overlay.snapshot(), index, onProgress) };
  }

  async sizeOf(filePath: string): Promise<number> {
    return (await stat(filePath)).size;
  }
}

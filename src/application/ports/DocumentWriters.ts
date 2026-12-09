import { ByteShift } from "../../domain/index/patch-sparse-index";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";
import { ReplaceQuery } from "../../protocol/WebviewRequest";

export type ByteProgress = (done: number, total: number) => void;

/** `inPlace`: no byte moved, the index holds. `shifts`: only lines were
 *  rewritten, shift the index. null: rebuild it. */
export interface SaveOutcome {
  inPlace: boolean;
  shifts: ByteShift[] | null;
}

export interface OverlayWriter {
  save(filePath: string, overlay: EditOverlay, index: SparseLineIndex, onProgress: ByteProgress): Promise<SaveOutcome>;
  sizeOf(filePath: string): Promise<number>;
}

export interface ReplaceResult {
  replacements: number;
}

export interface ReplaceWriter {
  replaceAll(
    filePath: string,
    query: ReplaceQuery,
    onProgress: (done: number, total: number, replacements: number) => void,
    beforeRename: () => Promise<void>,
  ): Promise<ReplaceResult>;
}

/** Writes the file with its edits to another path (Save As). */
export interface CopyWriter {
  copyWithEdits(source: string, destination: string, overlay: EditOverlay): Promise<void>;
}

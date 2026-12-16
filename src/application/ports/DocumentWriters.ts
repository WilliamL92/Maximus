import { IndexShift } from "../../domain/index/patch-sparse-index";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { EditOverlay } from "../../domain/overlay/EditOverlay";

export type ByteProgress = (done: number, total: number) => void;

export interface SaveOptions {
  onProgress?: ByteProgress;
  /** Releases every handle on the file: Windows refuses to replace a file
   *  open anywhere, even for reading. */
  beforeCommit?: () => Promise<void>;
  destination?: string;
  /** Syncs before replacing: a power cut leaves the old file or the new one. */
  durable?: boolean;
}

export interface SaveOutcome {
  inPlace: boolean;
  /** How to patch the index; null: rebuild it. */
  shifts: IndexShift[] | null;
  newSize: number;
  endsWithNewline: boolean;
}

export interface OverlayWriter {
  save(filePath: string, overlay: EditOverlay, index: SparseLineIndex, options: SaveOptions): Promise<SaveOutcome>;
}

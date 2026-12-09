import { SparseLineIndex } from "../../domain/index/SparseLineIndex";

export interface IndexProgress {
  bytesRead: number;
  totalBytes: number;
  linesIndexed: number;
}

/** Fills an empty index from the file, off the main thread. */
export interface IndexBuilder {
  build(
    filePath: string,
    index: SparseLineIndex,
    workers: number,
    onProgress?: (progress: IndexProgress) => void,
  ): Promise<void>;
}

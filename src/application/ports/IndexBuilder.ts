import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";

export interface IndexProgress {
  bytesRead: number;
  totalBytes: number;
  linesIndexed: number;
}

/** Builds the index of a file off the main thread; the index is replaced
 *  only once the build is complete. `workers` comes from the settings. */
export interface IndexBuilder {
  build(
    filePath: string,
    index: SparseLineIndex,
    options: { workers: unknown; abort?: AbortFlag },
    onProgress?: (progress: IndexProgress) => void,
  ): Promise<void>;
}

import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { HitStore } from "../../domain/search/HitStore";
import { SearchQuery } from "../../protocol/WebviewRequest";

export interface SearchListener {
  onCount(found: number): void;
  onProgress(bytesRead: number, totalBytes: number): void;
}

/** Raised by the caller to stop a search; the engine stops its workers. */
export interface AbortFlag {
  aborted: boolean;
}

export interface SearchEngine {
  search(
    file: { path: string; index: SparseLineIndex },
    query: SearchQuery & { workers: number },
    listener: SearchListener,
    abort: AbortFlag,
  ): Promise<HitStore>;
}

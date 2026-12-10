import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { HitStore } from "../../domain/search/HitStore";
import { SearchQuery } from "../../protocol/WebviewRequest";

export interface SearchListener {
  onCount(found: number): void;
  onProgress(bytesRead: number, totalBytes: number): void;
}

/** A search stopped through its AbortFlag rejects with an AbortError; one
 *  that reached the hit limit resolves with a store marked truncated. */
export interface SearchEngine {
  search(
    file: { path: string; index: SparseLineIndex },
    query: SearchQuery & { workers: number; maxHits?: number },
    listener: SearchListener,
    abort: AbortFlag,
  ): Promise<HitStore>;
}

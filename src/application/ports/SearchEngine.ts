import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { BlockSpan, HitCounts } from "../../domain/search/HitCounts";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { FoundMatch, TextPoint } from "./MatchFinder";

export interface SearchListener {
  onCount(found: number): void;
  onProgress(bytesRead: number, totalBytes: number): void;
}

export interface SearchedFile {
  path: string;
  index: SparseLineIndex;
}

/** Hits to read again in `blocks`, in file order: those before `from` are
 *  passed over, then `skip` more; the next ones are kept, `max` at most,
 *  none on a line from `untilLine` on. */
export interface HitPick {
  blocks: BlockSpan;
  from: TextPoint;
  skip: number;
  max: number;
  untilLine: number;
}

export interface PickedHits {
  /** The hits passed over before the first one kept. */
  before: number;
  hits: FoundMatch[];
}

/** Counts the hits of every block of the index, then reads a few blocks
 *  again to find the hits themselves: nothing kept grows with their
 *  number. Stopped through its AbortFlag, each rejects with an AbortError. */
export interface SearchEngine {
  count(file: SearchedFile, query: SearchQuery & { workers: number }, listener: SearchListener, abort: AbortFlag): Promise<HitCounts>;
  pick(file: SearchedFile, query: SearchQuery, pick: HitPick, abort: AbortFlag): Promise<PickedHits>;
}

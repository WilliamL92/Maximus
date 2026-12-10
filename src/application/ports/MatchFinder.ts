import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";

export interface TextPoint {
  line: number;
  col: number;
}

export interface FoundMatch extends TextPoint {
  length: number;
}

export interface LiteralSearch {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
}

/** Finds the first match of a literal in the file on disk, at or after
 *  `from` and, given `until`, starting before it; the workers read the
 *  file from the index anchor before `from` and stop at that match.
 *  Stopped through its AbortFlag, it rejects with an AbortError. */
export interface MatchFinder {
  findFirst(
    file: { path: string; index: SparseLineIndex },
    search: LiteralSearch & { workers: number },
    span: { from: TextPoint; until: TextPoint | null },
    abort: AbortFlag,
  ): Promise<FoundMatch | null>;
}

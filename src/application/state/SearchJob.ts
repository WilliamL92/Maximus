import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SearchQuery } from "../../protocol/WebviewRequest";

/** The search under way or last run for a document. */
export interface SearchJob {
  readonly abort: AbortFlag;
  readonly query: SearchQuery;
  readonly requestId: number;
  /** Settles once the search's workers are gone; never rejects. */
  done: Promise<void>;
  /** True once the search may hold handles on the file. */
  started: boolean;
  finished: boolean;
}

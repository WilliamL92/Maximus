import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { ReplaceQuery } from "../../protocol/WebviewRequest";

export interface ReplaceHooks {
  onProgress?(bytesProcessed: number, totalBytes: number, replacements: number): void;
  /** Called once the new file is written, right before it replaces the
   *  old one: every handle on the file must be released here (Windows). */
  beforeCommit?(): Promise<void>;
  abort?: AbortFlag;
  /** Waits for stable storage before replacing the file. */
  durable?: boolean;
}

export interface ReplaceOutcome {
  replacements: number;
  /** False when nothing matched: the file was not touched at all. */
  changed: boolean;
}

/** Rewrites every match in the file off the main thread, then installs the
 *  index of the new file, found while it was written: no reindexing. */
export interface ReplaceEngine {
  replaceAll(file: { path: string; index: SparseLineIndex }, query: ReplaceQuery, hooks: ReplaceHooks): Promise<ReplaceOutcome>;
}

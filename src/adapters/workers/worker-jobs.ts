import { LineMarks } from "../../domain/index/line-marks";
import { TempAttrs } from "../fs/temp-attrs";

/* What the main thread hands each worker, and what comes back. */

interface ByteSegment {
  filePath: string;
  startByte: number;
  endByte: number;
  workerId: number;
}

export interface IndexJob extends ByteSegment {
  step: number;
}

export interface SearchJob extends ByteSegment {
  startLine: number;
  /** The index anchors of the segment, the first one at its start. */
  marks: LineMarks;
  needle: Uint8Array;
  caseInsensitive: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  regexSource?: string;
  regexFlags?: string;
  /** Line numbers may not fit in 32 bits: more than 4 billion lines. */
  wideLines: boolean;
  /** Ctrl+D: only the first hit at or after this point, sent at once. */
  first?: { line: number; col: number };
}

export type IndexWorkerMessage =
  | { type: "progress"; bytesProcessed: number }
  | { type: "done"; count: number; lastByte: number; anchors: Float64Array }
  | { type: "error"; message: string };

export type SearchWorkerMessage =
  | { type: "progress"; bytesProcessed: number }
  | { type: "hits"; workerId: number; count: number; lines: Uint32Array | Float64Array; cols: Uint32Array; lens: Uint16Array }
  | { type: "done" }
  | { type: "error"; message: string };

/** A Replace All: the literal engine works on bytes, the regex engine on
 *  lines; both write `tempPath` and find the new file's anchors. */
export interface ReplaceJob {
  sourcePath: string;
  tempPath: string;
  attrs: TempAttrs;
  step: number;
  literal?: { needle: Uint8Array; replacement: Uint8Array; caseInsensitive: boolean; wholeWord: boolean };
  regex?: { source: string; flags: string; template: string };
  durable: boolean;
}

export type ReplaceWorkerMessage =
  | { type: "progress"; bytesProcessed: number; replacements: number }
  | { type: "done"; replacements: number; size: number; newlines: number; lastByte: number; anchors: Float64Array }
  | { type: "error"; message: string; code?: string; maximusCode?: string };

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

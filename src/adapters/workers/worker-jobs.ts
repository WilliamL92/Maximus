import { HitPick } from "../../application/ports/SearchEngine";
import { LineMarks } from "../../domain/index/line-marks";
import { TempAttrs } from "../fs/temp-attrs";
import { StopSignal } from "./stop-signal";

/* What the main thread hands each worker, and what comes back. */

interface ByteSegment {
  filePath: string;
  startByte: number;
  endByte: number;
  workerId: number;
}

export interface IndexJob extends ByteSegment {
  kind: "index";
  step: number;
}

export interface SearchJob extends ByteSegment {
  kind: "search";
  startLine: number;
  /** The index anchors of the segment, the first one at its start. */
  marks: LineMarks;
  needle: Uint8Array;
  caseInsensitive: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  regexSource?: string;
  regexFlags?: string;
  /** The hits to send back; without it, those of each anchor's block are
   *  counted instead. */
  pick?: Omit<HitPick, "blocks">;
}

/** The hits a pick kept, in file order: lines, UTF-16 columns, lengths. */
export interface PickedBatch {
  before: number;
  count: number;
  lines: Float64Array;
  cols: Float64Array;
  lens: Float64Array;
}

/** A job that failed; the system error code is kept for the message the
 *  user reads. */
export type JobFailure = { type: "error"; message: string; code?: string; maximusCode?: string };

export type IndexWorkerMessage =
  | { type: "progress"; bytesProcessed: number }
  | { type: "done"; count: number; lastByte: number; anchors: Float64Array }
  | JobFailure;

export type SearchWorkerMessage =
  | { type: "progress"; bytesProcessed: number; found: number }
  | { type: "done"; blocks?: Float64Array; picked?: PickedBatch }
  | JobFailure;

/** A Replace All: the literal engine works on bytes, the regex engine on
 *  lines; both write `tempPath` and find the new file's anchors. */
export interface ReplaceJob {
  kind: "replace";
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
  | JobFailure;

export type PoolJob = IndexJob | SearchJob | ReplaceJob;

/** What the host posts to a pooled worker: a job, and the stop cell of the
 *  run it belongs to. */
export interface PoolTask {
  job: PoolJob;
  stop: Int32Array;
}

/** What a pooled worker posts; a job that honoured its run's stop request
 *  ends with `stopped`. */
export type WorkerReply = IndexWorkerMessage | SearchWorkerMessage | ReplaceWorkerMessage | { type: "stopped" };

/** A job's last message, posted once its files are closed. */
export interface JobResult {
  message: WorkerReply;
  transfer?: ArrayBuffer[];
}

/** How a running job talks to the host. */
export interface JobChannel {
  post(message: WorkerReply, transfer?: ArrayBuffer[]): void;
  stop: StopSignal;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

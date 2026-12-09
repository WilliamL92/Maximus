/** What the main thread hands each worker, and what comes back. */

interface ByteSegment {
  filePath: string;
  startByte: number;
  endByte: number;
  workerId: number;
}

export interface IndexJob extends ByteSegment {
  estimatedLines: number;
}

export interface SearchJob extends ByteSegment {
  startLine: number;
  needle: Uint8Array;
  caseInsensitive: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  regexSource?: string;
  regexFlags?: string;
}

export type IndexWorkerMessage =
  | { type: "progress"; bytesProcessed: number }
  | { type: "done"; count: number; lastByte: number; lineStarts: Float64Array }
  | { type: "error"; message: string };

export type SearchWorkerMessage =
  | { type: "progress"; bytesProcessed: number }
  | { type: "hits"; workerId: number; count: number; lines: Int32Array; cols: Int32Array; lens: Int16Array }
  | { type: "done" }
  | { type: "error"; message: string };

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

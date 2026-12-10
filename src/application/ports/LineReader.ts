import { SparseLineIndex } from "../../domain/index/SparseLineIndex";

export interface ReadLineResult {
  text: string;
  /** The line is longer than what is shown: `text` is its start and a mark. */
  truncated: boolean;
}

/** Reads original lines of the file through its index. */
export interface LineReader {
  readLines(start: number, end: number): Promise<string[]>;
  readLine(line: number): Promise<ReadLineResult | null>;
  /** True once closing started: every later read is refused. */
  readonly closed: boolean;
  close(): Promise<void>;
}

export interface LineReaderFactory {
  open(filePath: string, index: SparseLineIndex): Promise<LineReader>;
}

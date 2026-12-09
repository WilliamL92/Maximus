import { SparseLineIndex } from "../../domain/index/SparseLineIndex";

/** Reads original lines of the file through its index. */
export interface LineReader {
  readLines(start: number, end: number): Promise<string[]>;
  close(): Promise<void>;
}

export interface LineReaderFactory {
  open(filePath: string, index: SparseLineIndex): Promise<LineReader>;
}

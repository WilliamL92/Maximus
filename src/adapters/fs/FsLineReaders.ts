import { open } from "node:fs/promises";
import { LineReader, LineReaderFactory } from "../../application/ports/LineReader";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { FsLineReader } from "./FsLineReader";

export class FsLineReaders implements LineReaderFactory {
  /** `truncatedMark` ends a line cut for its length, in the user's language. */
  constructor(private readonly truncatedMark: string) {}

  async open(filePath: string, index: SparseLineIndex): Promise<LineReader> {
    return new FsLineReader(await open(filePath, "r"), index, this.truncatedMark);
  }
}

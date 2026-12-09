import { FileHandle } from "node:fs/promises";
import { LineReader } from "../../application/ports/LineReader";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { offsetOfLine } from "./line-offsets";

const chunkBytes = 1 << 16;
const maxLineBytes = 1 << 16;
const empty: Buffer = Buffer.alloc(0);

/** Reads lines through the sparse index without loading more than the
 *  lines asked for; a line longer than 64 KB is cut, so one huge line can
 *  neither fill the memory nor freeze the webview. */
export class FsLineReader implements LineReader {
  constructor(
    private readonly file: FileHandle,
    private readonly index: SparseLineIndex,
    private readonly truncatedMark: string,
  ) {}

  async readLines(start: number, end: number): Promise<string[]> {
    const total = this.index.totalLines;
    if (end <= start || start >= total) return [];
    const wanted = Math.min(end, total) - start;
    let position = await offsetOfLine(this.index, start, this.file);
    const lines: string[] = [];
    let pending = empty;
    while (lines.length < wanted) {
      const chunk = Buffer.allocUnsafe(chunkBytes);
      const { bytesRead } = await this.file.read(chunk, 0, chunkBytes, position);
      if (bytesRead === 0) {
        if (pending.length > 0) lines.push(this.decode(pending));
        break;
      }
      position += bytesRead;
      const bytes = pending.length === 0 ? chunk.subarray(0, bytesRead) : Buffer.concat([pending, chunk.subarray(0, bytesRead)]);
      pending = this.splitLines(bytes, lines, wanted);
      if (pending.length > maxLineBytes * 4) {
        lines.push(this.decode(pending.subarray(0, maxLineBytes)) + this.truncatedMark);
        pending = empty;
      }
    }
    return lines;
  }

  close(): Promise<void> {
    return this.file.close();
  }

  /** Adds the complete lines of `bytes` (carriage returns dropped) until
   *  `wanted` are there; returns the bytes left over. */
  private splitLines(bytes: Buffer, lines: string[], wanted: number): Buffer {
    let lineStart = 0;
    for (let feed = bytes.indexOf(0x0a); feed !== -1 && lines.length < wanted; feed = bytes.indexOf(0x0a, lineStart)) {
      const lineEnd = feed > lineStart && bytes[feed - 1] === 0x0d ? feed - 1 : feed;
      lines.push(this.decode(bytes.subarray(lineStart, lineEnd)));
      lineStart = feed + 1;
    }
    return bytes.subarray(lineStart);
  }

  private decode(bytes: Buffer): string {
    if (bytes.length > maxLineBytes) return bytes.toString("utf8", 0, maxLineBytes) + this.truncatedMark;
    return bytes.toString("utf8");
  }
}

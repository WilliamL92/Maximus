import { FileHandle } from "node:fs/promises";
import { HitBatcher } from "./hit-batcher";
import { readChunks, ScanRange } from "./scan-range";

/** Regular expression search, line by line on decoded text: slower than
 *  the literal scan but with the exact JavaScript RegExp semantics. */
export class RegexScanner {
  private readonly regex: RegExp;

  constructor(
    pattern: { source: string; flags: string },
    private readonly hits: HitBatcher,
  ) {
    this.regex = new RegExp(pattern.source, pattern.flags);
  }

  async scan(file: FileHandle, range: ScanRange, onChunk: (bytesDone: number) => void): Promise<void> {
    let carry = "";
    let line = range.startLine;
    const visit = (chunk: Buffer, isLast: boolean) => {
      const text = carry + chunk.toString("utf8");
      const lastFeed = isLast ? text.length - 1 : text.lastIndexOf("\n");
      carry = lastFeed >= 0 ? text.slice(lastFeed + 1) : text;
      if (lastFeed >= 0) line = this.scanLines(text.slice(0, lastFeed + 1), line);
    };
    await readChunks(file, range, visit, onChunk);
  }

  private scanLines(text: string, line: number): number {
    let lineStart = 0;
    while (lineStart < text.length) {
      const feed = text.indexOf("\n", lineStart);
      const rawEnd = feed === -1 ? text.length : feed;
      const end = rawEnd > lineStart && text[rawEnd - 1] === "\r" ? rawEnd - 1 : rawEnd;
      this.matchLine(text.slice(lineStart, end), line);
      line++;
      if (feed === -1) break;
      lineStart = feed + 1;
    }
    return line;
  }

  private matchLine(text: string, line: number): void {
    const regex = this.regex;
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      this.hits.emit(line, match.index, match[0].length);
      // An empty match would match again at the same place forever.
      if (match.index === regex.lastIndex) regex.lastIndex++;
    }
  }
}

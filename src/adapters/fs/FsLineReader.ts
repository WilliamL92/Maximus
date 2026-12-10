import { FileHandle } from "node:fs/promises";
import { LineReader, ReadLineResult } from "../../application/ports/LineReader";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { findNthNewline } from "../bytes/newline-scan";
import { BufferPool } from "./buffer-pool";
import { LineAssembler } from "./line-assembler";
import { ReadHints } from "./ReadHints";

const maxLineBytes = 1 << 16;
const pool = new BufferPool(256 * 1024, 4);
/** The first read when the first line's start is already known. */
const sequentialReadBytes = 64 * 1024;

/** Reads lines through the sparse index without loading more than the
 *  lines asked for. A line longer than 64 KB is cut, so one huge line can
 *  neither fill the memory nor freeze the webview, and the caller is told:
 *  an edit built from a cut line would destroy the rest of it. */
export class FsLineReader implements LineReader {
  private closing: Promise<void> | null = null;
  private active = 0;
  private onIdle: (() => void) | null = null;
  private readonly hints: ReadHints;

  constructor(
    private readonly file: FileHandle,
    private readonly index: SparseLineIndex,
    private readonly truncatedMark: string,
  ) {
    this.hints = new ReadHints(index);
  }

  async readLines(start: number, end: number): Promise<string[]> {
    const lines: string[] = [];
    await this.scan(start, end, lines);
    return lines;
  }

  async readLine(line: number): Promise<ReadLineResult | null> {
    const lines: string[] = [];
    const truncated = await this.scan(line, line + 1, lines);
    return lines.length === 0 ? null : { text: lines[0], truncated };
  }

  get closed(): boolean {
    return this.closing !== null;
  }

  /** Idempotent; settles once the descriptor is released. Reads already
   *  running finish first, later ones are refused. */
  close(): Promise<void> {
    this.closing ??= (async () => {
      if (this.active > 0) await new Promise<void>((resolve) => (this.onIdle = resolve));
      await this.file.close().catch(() => undefined);
    })();
    return this.closing;
  }

  private async scan(start: number, end: number, out: string[]): Promise<boolean> {
    if (this.closing) throw new Error("The file is not open.");
    const total = this.index.totalLines;
    if (end <= start || start < 0 || start >= total) return false;
    this.active++;
    try {
      return await this.scanRange(start, Math.min(end, total), out);
    } finally {
      if (--this.active === 0 && this.onIdle) {
        const wake = this.onIdle;
        this.onIdle = null;
        wake();
      }
    }
  }

  /** One forward pass: from the nearest known line start to `start`, then
   *  decodes lines until `end`. Returns whether a line was cut. */
  private async scanRange(start: number, end: number, out: string[]): Promise<boolean> {
    const from = this.hints.bestStart(start);
    const generation = this.index.generation;
    const lines = new LineAssembler(out, end - start, this.truncatedMark, maxLineBytes);
    let position = from.offset;
    let skip = start - from.line;
    const buffer = pool.acquire();
    try {
      for (let size = skip > 0 ? buffer.length : sequentialReadBytes; ; size = buffer.length) {
        const { bytesRead } = await this.file.read(buffer, 0, size, position);
        if (bytesRead === 0) {
          if (skip === 0) lines.flush();
          break;
        }
        let at = 0;
        if (skip > 0) {
          const found = findNthNewline(buffer, 0, bytesRead, skip);
          if (found < 0) {
            skip += found + 1;
            position += bytesRead;
            continue;
          }
          at = found + 1;
          skip = 0;
          this.hints.remember(start, position + at, generation);
        }
        at = lines.take(buffer, at, bytesRead);
        if (lines.done) {
          this.hints.remember(end, position + at, generation);
          break;
        }
        lines.keep(buffer, at, bytesRead);
        position += bytesRead;
      }
    } finally {
      pool.release(buffer);
    }
    return lines.truncated;
  }
}

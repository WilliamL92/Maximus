import * as fs from 'fs';
import type { FileHandle } from 'fs/promises';
import { SparseLineIndex, LineHint } from './lineIndex';
import { findNthNewline } from './byteScan';

/**
 * Reads a range of lines [start, end) from the file without loading more than
 * necessary. Returns decoded UTF-8 lines and properly truncates very long
 * lines to avoid blowing up RAM/the webview.
 */
export interface ReadLinesOptions {
  maxLineBytes?: number; // truncate lines beyond this size
}

export interface ReadLineResult {
  text: string;
  /** true when the line is longer than `maxLineBytes` and `text` is only
   *  its beginning followed by the truncation marker. */
  truncated: boolean;
}

const TRUNCATION_MARKER = ' …[line truncated]';
const DEFAULT_MAX_LINE_BYTES = 1 << 16; // 64 KB per line by default

const READ_SIZE = 256 * 1024;
/** First read when we already know where the first line starts. */
const SEQUENTIAL_READ_SIZE = 64 * 1024;
const POOL_MAX = 4;
const pool: Buffer[] = [];
function acquire(): Buffer { return pool.pop() ?? Buffer.allocUnsafe(READ_SIZE); }
function release(b: Buffer): void { if (pool.length < POOL_MAX) pool.push(b); }

/** Known line starts kept per reader (scrolling re-reads the same area). */
const MAX_HINTS = 32;

export class FileReader {
  private closing: Promise<void> | null = null;
  private hints: LineHint[] = [];
  private hintGeneration = -1;
  /** Reads currently running, and who waits for them to finish. */
  private active = 0;
  private onIdle: (() => void) | null = null;

  private constructor(private readonly handle: FileHandle, private readonly index: SparseLineIndex) {}

  /**
   * Opens the file for reading. The reader owns a `FileHandle`: unlike a
   * raw numeric descriptor it cannot be closed twice, and it can never
   * silently start reading another file because the OS recycled the
   * descriptor number after a close.
   */
  static async open(filePath: string, index: SparseLineIndex): Promise<FileReader> {
    const handle = await fs.promises.open(filePath, 'r');
    return new FileReader(handle, index);
  }

  get closed(): boolean { return this.closing !== null; }

  /** Idempotent. Resolves once the descriptor is really released. Reads
   *  already running are allowed to finish first; reads started afterwards
   *  are refused. */
  close(): Promise<void> {
    if (!this.closing) {
      this.closing = (async () => {
        if (this.active > 0) await new Promise<void>((resolve) => { this.onIdle = resolve; });
        await this.handle.close().catch(() => undefined);
      })();
    }
    return this.closing;
  }

  /**
   * Reads lines [start, end). end is exclusive. Returns an array of strings
   * (without the trailing \n).
   */
  async readLines(start: number, end: number, opts: ReadLinesOptions = {}): Promise<string[]> {
    const lines: string[] = [];
    await this.scan(start, end, opts.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES, lines);
    return lines;
  }

  /** Reads one line and tells whether it had to be truncated (an edit
   *  built from a truncated line would destroy the rest of it). */
  async readLine(line: number, opts: ReadLinesOptions = {}): Promise<ReadLineResult | null> {
    const lines: string[] = [];
    const truncated = await this.scan(line, line + 1, opts.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES, lines);
    if (lines.length === 0) return null;
    return { text: lines[0], truncated };
  }

  // ---- internals -------------------------------------------------------

  private bestStart(line: number): LineHint {
    const index = this.index;
    if (this.hintGeneration !== index.generation) {
      this.hints = [];
      this.hintGeneration = index.generation;
    }
    const a = index.anchorIndexForLine(line);
    let bestLine = index.anchorLines[a];
    let bestOffset = index.anchorOffsets[a];
    for (let i = 0; i < this.hints.length; i++) {
      const h = this.hints[i];
      if (h.line <= line && h.line > bestLine) { bestLine = h.line; bestOffset = h.offset; }
    }
    return { line: bestLine, offset: bestOffset };
  }

  private remember(line: number, offset: number, generation: number): void {
    // The index may have been rebuilt while we were awaiting a read.
    if (generation !== this.index.generation || generation !== this.hintGeneration) return;
    const hints = this.hints;
    for (let i = 0; i < hints.length; i++) {
      if (hints[i].line === line) { hints[i].offset = offset; return; }
    }
    if (hints.length >= MAX_HINTS) hints.shift();
    hints.push({ line, offset });
  }

  /**
   * Single forward pass: skips from the nearest known line start to `start`,
   * then decodes lines until `end`. Appends to `out`; returns whether any
   * decoded line was truncated.
   */
  private async scan(start: number, end: number, maxLineBytes: number, out: string[]): Promise<boolean> {
    if (this.closing) throw new Error('The file is not open.');
    if (end <= start) return false;
    const total = this.index.totalLines;
    if (start < 0 || start >= total) return false;
    if (end > total) end = total;
    this.active++;
    try {
      return await this.scanRange(start, end, maxLineBytes, out);
    } finally {
      if (--this.active === 0 && this.onIdle) {
        const wake = this.onIdle;
        this.onIdle = null;
        wake();
      }
    }
  }

  private async scanRange(start: number, end: number, maxLineBytes: number, out: string[]): Promise<boolean> {
    const wanted = end - start;

    const from = this.bestStart(start);
    const generation = this.index.generation;
    let pos = from.offset;
    let skipLeft = start - from.line;

    // Partial line carried across read boundaries (bounded: we keep at most
    // maxLineBytes + 1 bytes of it — enough to decide about truncation —
    // and drop the rest instead of accumulating a monster line in RAM).
    let carry: Buffer | null = null;
    let carryLen = 0;
    let carryMore = false;
    let anyTruncated = false;

    const buf = acquire();
    try {
      let readSize = skipLeft > 0 ? READ_SIZE : SEQUENTIAL_READ_SIZE;
      for (;;) {
        const { bytesRead } = await this.handle.read(buf, 0, readSize, pos);
        readSize = READ_SIZE;
        if (bytesRead === 0) {
          // EOF: flush any pending bytes as the final line (no terminator,
          // so nothing is stripped).
          if (skipLeft === 0 && carryLen > 0 && out.length < wanted) {
            if (carryMore || carryLen > maxLineBytes) {
              out.push(carry!.toString('utf8', 0, maxLineBytes) + TRUNCATION_MARKER);
              anyTruncated = true;
            } else {
              out.push(carry!.toString('utf8', 0, carryLen));
            }
          }
          break;
        }

        let p = 0;
        if (skipLeft > 0) {
          const r = findNthNewline(buf, 0, bytesRead, skipLeft);
          if (r < 0) {
            skipLeft -= -(r + 1);
            pos += bytesRead;
            continue;
          }
          p = r + 1;
          skipLeft = 0;
          this.remember(start, pos + p, generation);
        }

        while (out.length < wanted) {
          const nl = buf.indexOf(0x0a, p);
          if (nl === -1 || nl >= bytesRead) break;
          if (carryLen === 0 && !carryMore) {
            // Whole line inside this read: decode straight from the buffer.
            let lineEnd = nl;
            if (lineEnd > p && buf[lineEnd - 1] === 0x0d) lineEnd--; // strip \r
            if (lineEnd - p > maxLineBytes) {
              out.push(buf.toString('utf8', p, p + maxLineBytes) + TRUNCATION_MARKER);
              anyTruncated = true;
            } else {
              out.push(buf.toString('utf8', p, lineEnd));
            }
          } else {
            // Line started in a previous read: finish assembling it.
            const room = maxLineBytes + 1 - carryLen;
            const part = nl - p;
            if (part > room) carryMore = true;
            const take = Math.min(part, room);
            if (take > 0) { buf.copy(carry!, carryLen, p, p + take); carryLen += take; }
            let len = carryLen;
            if (!carryMore && len > 0 && carry![len - 1] === 0x0d) len--; // strip \r
            if (carryMore || len > maxLineBytes) {
              out.push(carry!.toString('utf8', 0, maxLineBytes) + TRUNCATION_MARKER);
              anyTruncated = true;
            } else {
              out.push(carry!.toString('utf8', 0, len));
            }
            carryLen = 0;
            carryMore = false;
          }
          p = nl + 1;
        }

        if (out.length >= wanted) {
          this.remember(end, pos + p, generation);
          break;
        }

        // Keep the unfinished tail of this read for the next iteration.
        const tail = bytesRead - p;
        if (tail > 0) {
          if (!carry) carry = Buffer.allocUnsafe(maxLineBytes + 1);
          const room = maxLineBytes + 1 - carryLen;
          if (tail > room) carryMore = true;
          const take = Math.min(tail, room);
          if (take > 0) { buf.copy(carry, carryLen, p, p + take); carryLen += take; }
        }
        pos += bytesRead;
      }
    } finally {
      release(buf);
    }
    return anyTruncated;
  }
}

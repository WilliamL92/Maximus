import type { FileHandle } from 'fs/promises';
import { findNthNewline } from './byteScan';

/**
 * Sparse line index.
 *
 * For a file of N lines we keep one *anchor* — a `(line number, byte offset
 * of that line's first byte)` pair — roughly every `step` lines. The index
 * therefore costs O(N / step) memory. Resolving the offset of a line is a
 * binary search for the nearest anchor at or before it, followed by a
 * forward scan over at most ~`step` lines.
 *
 * Anchors are *not* required to sit on exact multiples of `step`:
 *  - the parallel builder emits them per byte range, each range counting
 *    its own newlines, so no worker ever has to record every line start;
 *  - a save patches the anchors in place (line and byte shifts) instead of
 *    re-reading the whole file, including when lines were added/removed.
 * The invariants are: `anchorLines` and `anchorOffsets` are parallel,
 * strictly increasing, start with `(0, 0)`, and every anchor offset is the
 * first byte of the line whose number sits at the same position.
 */
export interface IndexProgress {
  bytesRead: number;
  totalBytes: number;
  linesIndexed: number;
}

/** Byte extent of one line. */
export interface LineSpan {
  /** Offset of the first byte of the line. */
  start: number;
  /** Offset just past the line content (before `\r\n` / `\n`, or EOF). */
  contentEnd: number;
  /** Offset of the first byte of the next line (== EOF for the last line). */
  next: number;
}

/** A known `(line, offset)` pair closer to the target than any anchor. */
export interface LineHint {
  line: number;
  offset: number;
}

/**
 * One replaced byte range of a rewrite, as seen by the index.
 * `[start, end)` are offsets in the file *before* the rewrite.
 */
export interface IndexShift {
  start: number;
  end: number;
  /** bytes written in place of the range, minus `end - start`. */
  deltaBytes: number;
  /** `\n` written in place of the range, minus `\n` removed with it. */
  deltaLines: number;
}

const SCRATCH_SIZE = 64 * 1024;
const SCRATCH_POOL_MAX = 8;
const scratchPool: Buffer[] = [];

/**
 * Small free-list of read buffers. Every async call owns its buffer for the
 * whole call, so concurrent lookups never share one; steady state performs
 * no allocation at all.
 */
export function acquireScratch(): Buffer {
  return scratchPool.pop() ?? Buffer.allocUnsafe(SCRATCH_SIZE);
}
export function releaseScratch(buf: Buffer): void {
  if (buf.length === SCRATCH_SIZE && scratchPool.length < SCRATCH_POOL_MAX) scratchPool.push(buf);
}

/** Above this many lines between two neighbouring anchors (as a multiple of
 *  `step`) a patched index is considered degraded and gets rebuilt. */
const MAX_GAP_FACTOR = 8;

export class SparseLineIndex {
  /** anchorLines[i] = 0-based number of the line starting at anchorOffsets[i]. */
  public anchorLines: number[] = [0];
  public anchorOffsets: number[] = [0];
  public totalLines = 0;
  public totalBytes = 0;
  /** File size at index time (offset one past the last byte). */
  public eofOffset = 0;
  /** true if the file does not end with a \n (trailing line without newline) */
  public hasTrailingLine = false;
  /** Bumped every time the anchors are rebuilt or patched, so holders of
   *  derived data (read hints) can notice that it went stale. */
  public generation = 0;

  public readonly step: number;

  constructor(public readonly filePath: string, step: number = 1000) {
    this.step = sanitizeStep(step);
  }

  /** Back to the "nothing indexed yet" state (keeps `filePath` / `step`). */
  reset(): void {
    this.anchorLines = [0];
    this.anchorOffsets = [0];
    this.totalLines = 0;
    this.totalBytes = 0;
    this.eofOffset = 0;
    this.hasTrailingLine = false;
    this.generation++;
  }

  /** Installs the result of a complete scan of the file. */
  install(
    anchorLines: number[],
    anchorOffsets: number[],
    newlineCount: number,
    size: number,
    endsWithNewline: boolean
  ): void {
    this.anchorLines = anchorLines;
    this.anchorOffsets = anchorOffsets;
    this.totalBytes = size;
    this.eofOffset = size;
    this.hasTrailingLine = size > 0 && !endsWithNewline;
    this.totalLines = newlineCount + (this.hasTrailingLine ? 1 : 0);
    this.generation++;
  }

  /** Index of the last anchor whose line is <= `line`. */
  anchorIndexForLine(line: number): number {
    const lines = this.anchorLines;
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (lines[mid] <= line) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /** Index of the last anchor whose offset is <= `offset`. */
  anchorIndexForOffset(offset: number): number {
    const offs = this.anchorOffsets;
    let lo = 0;
    let hi = offs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (offs[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /**
   * Returns the byte offset of the start of line `line` (0-indexed).
   * `hint`, when given, is a known `(line, offset)` pair at or before the
   * requested line; it is used when it is closer than the nearest anchor
   * (callers that resolve many nearby lines pass their previous result).
   */
  async offsetOfLine(line: number, fh: FileHandle, hint?: LineHint): Promise<number> {
    if (line <= 0) return 0;
    if (line >= this.totalLines) return this.eofOffset;
    const a = this.anchorIndexForLine(line);
    let baseLine = this.anchorLines[a];
    let pos = this.anchorOffsets[a];
    if (hint && hint.line <= line && hint.line > baseLine) {
      baseLine = hint.line;
      pos = hint.offset;
    }
    let remaining = line - baseLine;
    if (remaining === 0) return pos;

    const buf = acquireScratch();
    try {
      while (remaining > 0) {
        const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
        if (bytesRead === 0) return pos;
        const r = findNthNewline(buf, 0, bytesRead, remaining);
        if (r >= 0) return pos + r + 1;
        remaining -= -(r + 1);
        pos += bytesRead;
      }
      return pos;
    } finally {
      releaseScratch(buf);
    }
  }

  /**
   * Byte extent of line `line`: where it starts, where its content ends
   * (line terminator excluded) and where the next line starts. Used by the
   * save planner so an edited line keeps its own terminator (`\n` or
   * `\r\n`) byte for byte.
   */
  async lineSpan(line: number, fh: FileHandle, hint?: LineHint): Promise<LineSpan> {
    const start = await this.offsetOfLine(line, fh, hint);
    if (line >= this.totalLines) return { start, contentEnd: start, next: start };
    const buf = acquireScratch();
    try {
      let pos = start;
      let prevByte = -1; // last byte of the previous chunk (a `\r` split across chunks)
      for (;;) {
        const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
        if (bytesRead === 0) {
          // EOF without a terminator: bare last line.
          return { start, contentEnd: pos, next: pos };
        }
        const nl = buf.indexOf(0x0a);
        if (nl !== -1 && nl < bytesRead) {
          const nlAbs = pos + nl;
          const before = nl > 0 ? buf[nl - 1] : prevByte;
          const contentEnd = (nlAbs > start && before === 0x0d) ? nlAbs - 1 : nlAbs;
          return { start, contentEnd, next: nlAbs + 1 };
        }
        prevByte = buf[bytesRead - 1];
        pos += bytesRead;
      }
    } finally {
      releaseScratch(buf);
    }
  }
}

export function sanitizeStep(step: unknown): number {
  // The value comes from user settings: 0, a negative number, a fraction or
  // a string must never reach the scan loops (a step of 0 used to spin the
  // extension host forever).
  const n = typeof step === 'number' && Number.isFinite(step) ? Math.floor(step) : 1000;
  if (n < 16) return 16;
  if (n > 1_000_000) return 1_000_000;
  return n;
}

/**
 * Patches a SparseLineIndex in place after a surgical rewrite, without
 * re-reading the file.
 *
 * `shifts` lists the replaced byte ranges of the *old* file, sorted by
 * `start` and non-overlapping (zero-width ranges are insertions). For an
 * anchor at old offset X:
 *   - every shift that lies entirely before X (`start < X` and `end <= X`)
 *     moves it by `deltaBytes` and renumbers it by `deltaLines`;
 *   - an anchor strictly inside a replaced range pointed at a line that no
 *     longer exists, so it is dropped;
 *   - an anchor exactly at the start of a replaced range — including a
 *     zero-width one — stays where the preceding shifts put it: whatever is
 *     written there (inserted lines, or the new content of an empty line)
 *     begins a line, and that line carries the anchor's number.
 *
 * `newSize` / `endsWithNewline` describe the rewritten file.
 *
 * Cost: O(anchors + shifts) — a few ms for a 30 GB file, versus a full
 * rescan. Returns `false` (index left untouched) when the patched index
 * would be degraded (too many lines between two anchors after large
 * insertions): the caller then rebuilds it.
 */
export function patchSparseIndex(
  index: SparseLineIndex,
  shifts: readonly IndexShift[],
  newSize: number,
  endsWithNewline: boolean
): boolean {
  const oldLines = index.anchorLines;
  const oldOffsets = index.anchorOffsets;
  const n = oldLines.length;

  let totalDeltaLines = 0;
  for (const s of shifts) totalDeltaLines += s.deltaLines;
  const oldNewlines = index.totalLines - (index.hasTrailingLine ? 1 : 0);
  const newNewlines = oldNewlines + totalDeltaLines;
  if (newNewlines < 0 || newSize < 0) return false;

  // Line 0 always starts at offset 0, whatever was inserted or removed.
  const lines: number[] = [0];
  const offsets: number[] = [0];
  let si = 0;
  let cumBytes = 0;
  let cumLines = 0;
  const maxGap = index.step * MAX_GAP_FACTOR;

  for (let k = 0; k < n; k++) {
    const x = oldOffsets[k];
    while (si < shifts.length && shifts[si].start < x && shifts[si].end <= x) {
      cumBytes += shifts[si].deltaBytes;
      cumLines += shifts[si].deltaLines;
      si++;
    }
    // `shifts[si]` (if any) is the first one that is not entirely before x.
    if (si < shifts.length && shifts[si].start < x) continue; // strictly inside: dropped
    const nl = oldLines[k] + cumLines;
    const no = x + cumBytes;
    if (no >= newSize) continue; // nothing starts at/after EOF
    const last = lines.length - 1;
    // Keep both arrays strictly increasing (an anchor at the end of a
    // deleted range collapses onto the one at its start).
    if (nl <= lines[last] || no <= offsets[last]) continue;
    if (nl - lines[last] > maxGap) return false;
    lines.push(nl);
    offsets.push(no);
  }
  // Tail gap (lines after the last anchor).
  if (newNewlines - lines[lines.length - 1] > maxGap) return false;

  index.install(lines, offsets, newNewlines, newSize, endsWithNewline);
  return true;
}

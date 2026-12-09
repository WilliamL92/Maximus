/**
 * Search worker over a [startByte, endByte) range of a file.
 * The worker also receives startLine = 0-indexed number of the first line
 * contained in the range (taken by the main thread from the sparse index).
 * It returns its hits in batches via parentPort.
 *
 * The range starts on a line start (anchor), so the worker never has to
 * look outside of it.
 *
 * I/O is synchronous on purpose: this thread has nothing else to do, and
 * `readSync` does not go through libuv's 4-thread pool — with async reads
 * every worker of every editor would queue behind those same 4 threads.
 *
 * Memory: one reused buffer for the raw bytes (plus one for the ASCII
 * lower-cased copy in case-insensitive mode). No per-chunk allocation.
 */
import { parentPort, workerData } from 'worker_threads';
import * as fs from 'fs';
import {
  ScanBuffer,
  countNewlines,
  isWordByte,
  lowerAsciiInto,
  toLowerAscii,
  utf16Units,
  utf8SplitPoint,
} from './byteScan';

interface WorkerInput {
  filePath: string;
  startByte: number;
  endByte: number;       // exclusive
  startLine: number;     // 0-indexed number of the 1st line of the segment
  needle: Uint8Array;    // pattern (already UTF-8 encoded)
  caseInsensitive: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  // For regex mode we use RegExp inside the worker (JS regex stays
  // confined to the worker, no main-thread cost, and a runaway pattern is
  // stopped by terminating the thread).
  regexSource?: string;
  regexFlags?: string;
  /** true when line numbers may not fit in 32 bits (> 4 billion lines). */
  wideLines?: boolean;
  workerId: number;
}

const data = workerData as WorkerInput;
const port = parentPort!;

const NL = 0x0a;
const CHUNK = 1 << 20;            // bytes read per iteration
const PROGRESS_EVERY = 1 << 22;   // progress message every 4 MB
/** An unfinished line is kept whole in the buffer up to this size; past it
 *  only the bytes still needed are kept (see `runLiteral`). */
const MAX_KEEP = 1 << 20;
/** Regex mode needs whole lines as strings: the buffer grows up to this
 *  size, beyond which a line is searched in several pieces. */
const MAX_REGEX_LINE = 1 << 26;   // 64 MB

const MAX_COL = 0xffffffff;
const MAX_LEN = 0xffff;

// Batch in typed arrays: zero-copy (transferable) transfer to the main thread.
// 16384 hits / batch = 160 KB. Aligned with HIT_CHUNK_SIZE in hitStore.ts.
const BATCH = 1 << 14;
const wide = !!data.wideLines;
function newLines(): Uint32Array | Float64Array {
  return wide ? new Float64Array(BATCH) : new Uint32Array(BATCH);
}
let bufLines = newLines();
let bufCols = new Uint32Array(BATCH);
let bufLens = new Uint16Array(BATCH);
let bufCount = 0;

function flush() {
  if (bufCount === 0) return;
  // The buffers are transferred (not copied), so a fresh set is allocated
  // for the next batch.
  const sentLines = bufLines;
  const sentCols = bufCols;
  const sentLens = bufLens;
  const sentCount = bufCount;
  bufLines = newLines();
  bufCols = new Uint32Array(BATCH);
  bufLens = new Uint16Array(BATCH);
  bufCount = 0;
  port.postMessage(
    { type: 'hits', workerId: data.workerId, count: sentCount, lines: sentLines, cols: sentCols, lens: sentLens },
    [sentLines.buffer as ArrayBuffer, sentCols.buffer as ArrayBuffer, sentLens.buffer as ArrayBuffer]
  );
}

function emit(line: number, column: number, length: number) {
  bufLines[bufCount] = line;
  bufCols[bufCount] = column > MAX_COL ? MAX_COL : column;
  bufLens[bufCount] = length > MAX_LEN ? MAX_LEN : length;
  bufCount++;
  if (bufCount >= BATCH) flush();
}

function postProgress(bytesProcessed: number) {
  port.postMessage({ type: 'progress', workerId: data.workerId, bytesProcessed });
}

/**
 * Literal search, on bytes.
 *
 * The buffer is a sliding window over the range. Each iteration appends
 * one chunk, then:
 *   - jumps from match to match with `Buffer.indexOf` (memmem), on the raw
 *     bytes or on their ASCII-lower-cased copy;
 *   - catches the line counter up between two matches with a word-at-a-time
 *     newline count;
 *   - computes the column of a hit incrementally from the previous hit of
 *     the same line, so a line holding many hits is decoded once, not once
 *     per hit.
 * Complexity = O(bytes), whatever the number of lines, the length of the
 * lines or the number of matches.
 *
 * Between two iterations only the unfinished line is kept (from the last
 * position whose column is known). If that line is longer than MAX_KEEP,
 * its column count is brought forward and the bytes are dropped: a file
 * made of one multi-gigabyte line is searched in constant memory.
 */
function runLiteral(): number {
  const needleRaw = Buffer.from(data.needle);
  const needleLen = needleRaw.length;
  // A match never spans two lines.
  if (needleLen === 0 || needleRaw.includes(NL)) return 0;
  const ci = data.caseInsensitive;
  const ww = data.wholeWord;
  const needle = ci ? toLowerAscii(needleRaw) : needleRaw;
  // The bytes of a match are those of the needle (ASCII case aside), so
  // every hit has the same length once decoded.
  const needleUnits = needleRaw.toString('utf8').length;

  const capacity = CHUNK + MAX_KEEP + needleLen + 8;
  const raw = new ScanBuffer(capacity);
  const low = ci ? new ScanBuffer(capacity) : raw;
  const rawBytes = raw.bytes;
  const hayBytes = low.bytes;

  const fd = fs.openSync(data.filePath, 'r');
  try {
    let filePos = data.startByte;
    let dataLen = 0;            // valid bytes in the buffer
    let lineNo = data.startLine;
    let lineStart = 0;          // buffer index of the current line's first byte (< 0: already dropped)
    let colPos = 0;             // buffer index up to which the columns of the current line are counted
    let colUnits = 0;           // UTF-16 units of the current line before colPos
    let scanFrom = 0;           // where the next needle lookup starts
    let nlFrom = 0;             // newlines before this index are already counted
    let total = 0;
    let sinceProgress = 0;

    for (;;) {
      const want = Math.min(CHUNK, data.endByte - filePos);
      const n = want > 0 ? fs.readSync(fd, rawBytes, dataLen, want, filePos) : 0;
      if (ci && n > 0) lowerAsciiInto(raw, low, dataLen + n, dataLen);
      filePos += n;
      dataLen += n;
      const final = n === 0 || filePos >= data.endByte;
      // A match is only judged once the byte that follows it is known
      // (whole-word test): candidates starting at `limit` or later wait for
      // the next chunk.
      const limit = final ? dataLen : dataLen - needleLen;

      if (limit > scanFrom) {
        const hay = hayBytes.subarray(0, dataLen);
        let found = hay.indexOf(needle, scanFrom);
        while (found !== -1 && found < limit) {
          if (found > nlFrom) {
            const c = countNewlines(raw, nlFrom, found);
            if (c > 0) {
              lineNo += c;
              lineStart = rawBytes.lastIndexOf(NL, found - 1) + 1;
              colPos = lineStart;
              colUnits = 0;
            }
            nlFrom = found;
          }
          let accept = true;
          if (ww) {
            const before = found > lineStart ? rawBytes[found - 1] : 0;
            const afterIdx = found + needleLen;
            const after = afterIdx < dataLen && rawBytes[afterIdx] !== NL ? rawBytes[afterIdx] : 0;
            if (isWordByte(before) || isWordByte(after)) accept = false;
          }
          if (accept) {
            colUnits += utf16Units(rawBytes, colPos, found);
            colPos = found;
            emit(lineNo, colUnits, needleUnits);
            total++;
            scanFrom = found + needleLen;
          } else {
            // Rejected candidate: the next one may overlap it.
            scanFrom = found + 1;
          }
          if (scanFrom >= limit) break;
          found = hay.indexOf(needle, scanFrom);
        }
        // No candidate starts in [scanFrom, limit).
        if (scanFrom < limit) scanFrom = limit;
      }

      sinceProgress += n;
      if (sinceProgress >= PROGRESS_EVERY) {
        sinceProgress = 0;
        postProgress(filePos - data.startByte);
      }
      if (final) break;

      // ---- Slide the window. One byte of context is kept before the next
      // lookup position (whole-word test of a candidate starting there).
      const ctx = scanFrom > 0 ? scanFrom - 1 : 0;
      if (ctx > nlFrom) {
        const c = countNewlines(raw, nlFrom, ctx);
        if (c > 0) {
          lineNo += c;
          lineStart = rawBytes.lastIndexOf(NL, ctx - 1) + 1;
          colPos = lineStart;
          colUnits = 0;
        }
        nlFrom = ctx;
      }
      if (ctx - colPos > MAX_KEEP) {
        // Very long line: account for what is dropped instead of keeping it.
        const cut = utf8SplitPoint(rawBytes, ctx, colPos);
        colUnits += utf16Units(rawBytes, colPos, cut);
        colPos = cut;
      }
      const cut = colPos;
      if (cut > 0) {
        rawBytes.copyWithin(0, cut, dataLen);
        if (ci) hayBytes.copyWithin(0, cut, dataLen);
        dataLen -= cut;
        scanFrom -= cut;
        nlFrom -= cut;
        lineStart -= cut;
        colPos = 0;
      }
    }
    return total;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Regex search: standard RegExp semantics, applied line by line.
 *
 * Bytes are carried from one chunk to the next and only *complete lines*
 * are decoded, so a multi-byte character can never be cut in two by a
 * chunk boundary.
 */
function runRegex(): number {
  const re = new RegExp(data.regexSource!, data.regexFlags!);
  let buf = Buffer.allocUnsafe(CHUNK + (1 << 16));
  const fd = fs.openSync(data.filePath, 'r');
  try {
    let filePos = data.startByte;
    let dataLen = 0;
    let lineNo = data.startLine;
    let colBase = 0;   // units of the current line already searched (lines > MAX_REGEX_LINE only)
    let total = 0;
    let sinceProgress = 0;

    const scanLine = (line: string) => {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line)) !== null) {
        emit(lineNo, colBase + m.index, m[0].length);
        total++;
        if (m.index === re.lastIndex) re.lastIndex++;
      }
    };

    /** Searches `text`, made of complete lines. A last piece without `\n`
     *  is the last line of the range. */
    const scanLines = (text: string) => {
      let lineStart = 0;
      const len = text.length;
      while (lineStart <= len) {
        const nl = text.indexOf('\n', lineStart);
        if (nl === -1 && lineStart >= len) break;
        let lineEnd = nl === -1 ? len : nl;
        if (lineEnd > lineStart && text.charCodeAt(lineEnd - 1) === 0x0d) lineEnd--;
        scanLine(text.slice(lineStart, lineEnd));
        lineNo++;
        colBase = 0;
        if (nl === -1) break;
        lineStart = nl + 1;
      }
    };

    for (;;) {
      if (dataLen === buf.length) {
        // The buffer holds a single unfinished line.
        if (buf.length < MAX_REGEX_LINE) {
          const bigger = Buffer.allocUnsafe(Math.min(MAX_REGEX_LINE, buf.length * 2));
          buf.copy(bigger, 0, 0, dataLen);
          buf = bigger;
        } else {
          // Line longer than MAX_REGEX_LINE: search what we have as one
          // piece of it and go on (a match straddling the cut is missed).
          const cut = utf8SplitPoint(buf, dataLen - 4, 0);
          const piece = buf.toString('utf8', 0, cut);
          scanLine(piece);
          colBase += piece.length;
          buf.copyWithin(0, cut, dataLen);
          dataLen -= cut;
        }
      }
      const want = Math.min(buf.length - dataLen, data.endByte - filePos);
      const n = want > 0 ? fs.readSync(fd, buf, dataLen, want, filePos) : 0;
      filePos += n;
      dataLen += n;
      const final = n === 0 || filePos >= data.endByte;

      // Locate the last line ending to defer the incomplete tail.
      const end = final ? dataLen : buf.lastIndexOf(NL, dataLen - 1) + 1;
      if (end > 0) {
        scanLines(buf.toString('utf8', 0, end));
        if (end < dataLen) buf.copyWithin(0, end, dataLen);
        dataLen -= end;
      }

      sinceProgress += n;
      if (sinceProgress >= PROGRESS_EVERY) {
        sinceProgress = 0;
        postProgress(filePos - data.startByte);
      }
      if (final) break;
    }
    return total;
  } finally {
    fs.closeSync(fd);
  }
}

try {
  const total = data.isRegex ? runRegex() : runLiteral();
  flush();
  port.postMessage({ type: 'done', workerId: data.workerId, total });
} catch (e: any) {
  const message = typeof e?.message === 'string' ? e.message : String(e);
  port.postMessage({ type: 'error', workerId: data.workerId, message });
}

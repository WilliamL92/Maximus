/**
 * Replace All worker.
 *
 * Reads the source file sequentially and writes the result to a temporary
 * file created by this thread (exclusive create). The main thread only
 * has to rename that file over the original once we are done — and never
 * runs the user's pattern itself.
 *
 * Two engines:
 *   - "literal": works on bytes (`Buffer.indexOf`), never decodes anything.
 *     Everything that is not a match is copied verbatim, so line endings
 *     and non-UTF-8 bytes come out exactly as they went in.
 *   - "regex": standard RegExp / String#replace semantics, line by line.
 *     Lines without a match — and every line terminator — are copied
 *     verbatim; only the content of a line that actually matches is
 *     decoded and re-encoded.
 *
 * Everything written goes through one buffer that is scanned for line
 * starts on its way to disk, so the sparse index of the *new* file comes
 * back with the result: no reindexing pass after a Replace All.
 *
 * I/O is synchronous on purpose (dedicated thread, keeps libuv's pool free).
 */
import { parentPort, workerData } from 'worker_threads';
import * as fs from 'fs';
import {
  AnchorScanState,
  ScanBuffer,
  isWordByte,
  lowerAsciiInto,
  scanForAnchors,
  toLowerAscii,
} from './byteScan';
import { TmpAttrs, applyTmpAttrsSync, tmpCreateMode } from './atomicFile';
import { expandReplacement } from './search';

interface WorkerInput {
  srcPath: string;
  tmpPath: string;
  attrs: TmpAttrs;
  /** Sparse index step of the document (anchors are emitted for it). */
  step: number;
  engine: 'literal' | 'regex';
  // literal engine
  needle?: Uint8Array;
  caseInsensitive?: boolean;
  wholeWord?: boolean;
  replacement?: Uint8Array;
  // regex engine
  regexSource?: string;
  regexFlags?: string;
  template?: string;
  /** Flush the result to stable storage before reporting it done. */
  durable?: boolean;
}

const data = workerData as WorkerInput;
const port = parentPort!;

const NL = 0x0a;
const CR = 0x0d;
const CHUNK = 1 << 20;            // bytes read per iteration
const SINK_SIZE = 1 << 22;        // output buffer
const PROGRESS_EVERY = 1 << 22;   // progress message every 4 MB
/** Regex mode needs whole lines as strings. A longer line is refused
 *  rather than processed in pieces: a replace must never guess. */
const MAX_REGEX_LINE = 1 << 28;   // 256 MB

/** Output side: buffers, scans for anchors, writes. */
class Sink {
  private readonly sb = new ScanBuffer(SINK_SIZE);
  private len = 0;
  private readonly state: AnchorScanState;
  readonly anchors: number[] = [];
  /** Bytes already handed to the file. */
  written = 0;
  lastByte = -1;

  constructor(private readonly fd: number, private readonly step: number) {
    this.state = { count: 0, untilAnchor: step, lastNlEnd: -1 };
  }

  get newlines(): number { return this.state.count; }

  append(src: Buffer, from: number, to: number): void {
    const dst = this.sb.bytes;
    while (from < to) {
      const n = Math.min(to - from, dst.length - this.len);
      src.copy(dst, this.len, from, from + n);
      this.len += n;
      from += n;
      if (this.len === dst.length) this.flush();
    }
  }

  appendString(s: string): void {
    if (s.length === 0) return;
    const dst = this.sb.bytes;
    // Worst case 3 bytes per UTF-16 unit: when it certainly fits, encode
    // straight into the output buffer.
    if (s.length * 3 <= dst.length - this.len) {
      this.len += dst.write(s, this.len, 'utf8');
      if (this.len === dst.length) this.flush();
    } else {
      const b = Buffer.from(s, 'utf8');
      this.append(b, 0, b.length);
    }
  }

  flush(): void {
    if (this.len === 0) return;
    const bytes = this.sb.bytes;
    scanForAnchors(this.sb, 0, this.len, this.written, this.step, this.state, this.anchors);
    let off = 0;
    while (off < this.len) {
      const w = fs.writeSync(this.fd, bytes, off, this.len - off);
      // A short write (disk full, quota) is an error — never a silently
      // truncated file.
      if (!(w > 0)) throw new Error('Write failed (no space left on device?).');
      off += w;
    }
    this.lastByte = bytes[this.len - 1];
    this.written += this.len;
    this.len = 0;
  }
}

let replacements = 0;
let sinceProgress = 0;
function progress(readNow: number, bytesProcessed: number): void {
  sinceProgress += readNow;
  if (sinceProgress < PROGRESS_EVERY) return;
  sinceProgress = 0;
  port.postMessage({ type: 'progress', bytesProcessed, replacements });
}

/**
 * Literal engine. Sliding window over the file; between two iterations
 * only the bytes that can still take part in a match are kept (the length
 * of the needle, plus one byte of context for the whole-word test), so
 * memory is constant whatever the length of the lines.
 */
function runLiteral(src: number, sink: Sink): void {
  const needleRaw = Buffer.from(data.needle!);
  const needleLen = needleRaw.length;
  const ci = !!data.caseInsensitive;
  const ww = !!data.wholeWord;
  const needle = ci ? toLowerAscii(needleRaw) : needleRaw;
  const repl = Buffer.from(data.replacement!);

  const capacity = CHUNK + needleLen + 8;
  const raw = new ScanBuffer(capacity);
  const low = ci ? new ScanBuffer(capacity) : raw;
  const rawBytes = raw.bytes;
  const hayBytes = low.bytes;

  let filePos = 0;
  let dataLen = 0;
  let scanFrom = 0;   // where the next needle lookup starts
  let copyFrom = 0;   // bytes before this index are already emitted (or replaced)

  for (;;) {
    const n = fs.readSync(src, rawBytes, dataLen, CHUNK, filePos);
    if (ci && n > 0) lowerAsciiInto(raw, low, dataLen + n, dataLen);
    filePos += n;
    dataLen += n;
    const final = n === 0;
    // A candidate is only judged once the byte that follows it is known.
    const limit = final ? dataLen : dataLen - needleLen;

    if (needleLen > 0 && limit > scanFrom) {
      const hay = hayBytes.subarray(0, dataLen);
      let found = hay.indexOf(needle, scanFrom);
      while (found !== -1 && found < limit) {
        let accept = true;
        if (ww) {
          // The byte before index 0 only exists at the very start of the
          // file; a line terminator is not a word byte, so line starts and
          // ends need no special case.
          const before = found > 0 ? rawBytes[found - 1] : 0;
          const afterIdx = found + needleLen;
          const after = afterIdx < dataLen ? rawBytes[afterIdx] : 0;
          if (isWordByte(before) || isWordByte(after)) accept = false;
        }
        if (accept) {
          sink.append(rawBytes, copyFrom, found);
          sink.append(repl, 0, repl.length);
          replacements++;
          copyFrom = found + needleLen;
          scanFrom = copyFrom;
        } else {
          scanFrom = found + 1;
        }
        if (scanFrom >= limit) break;
        found = hay.indexOf(needle, scanFrom);
      }
      if (scanFrom < limit) scanFrom = limit;
    }

    if (final) {
      sink.append(rawBytes, copyFrom, dataLen);
      return;
    }
    progress(n, filePos);

    // Slide: emit what is settled, keep one byte of context before the
    // next lookup position.
    const keep = scanFrom > 0 ? scanFrom - 1 : 0;
    if (keep > copyFrom) {
      sink.append(rawBytes, copyFrom, keep);
      copyFrom = keep;
    }
    if (keep > 0) {
      rawBytes.copyWithin(0, keep, dataLen);
      if (ci) hayBytes.copyWithin(0, keep, dataLen);
      dataLen -= keep;
      scanFrom -= keep;
      copyFrom -= keep;
    }
  }
}

/**
 * Regex engine: the pattern is applied to each line separately (line
 * terminator excluded), exactly like String#replace on that line.
 */
function runRegex(src: number, sink: Sink): void {
  const re = new RegExp(data.regexSource!, data.regexFlags!);
  const template = data.template!;
  const replacer = (...args: any[]) => {
    replacements++;
    return expandReplacement(template, args);
  };

  let buf = Buffer.allocUnsafe(CHUNK + (1 << 16));
  let filePos = 0;
  let dataLen = 0;

  /** Processes `buf[0, end)`: complete lines, plus — at end of file only —
   *  a last line without terminator. */
  const processLines = (end: number) => {
    const text = buf.toString('utf8', 0, end);
    const len = text.length;
    // One UTF-16 unit per byte: string offsets are byte offsets.
    const direct = len === end;
    let sPos = 0;          // line start in `text`
    let bPos = 0;          // line start in `buf`
    let pendingFrom = 0;   // bytes of `buf` not emitted yet
    while (sPos < len) {
      const sNl = text.indexOf('\n', sPos);
      let bNl: number;
      if (sNl === -1) {
        bNl = end;
      } else if (direct) {
        bNl = sNl;
      } else {
        // The k-th '\n' of the text is the k-th 0x0A byte.
        bNl = buf.indexOf(NL, bPos);
        if (bNl === -1 || bNl >= end) throw new Error('Internal error: line mapping mismatch. The file was left unchanged.');
      }
      let sContentEnd = sNl === -1 ? len : sNl;
      let bContentEnd = bNl;
      if (sNl !== -1 && sContentEnd > sPos && text.charCodeAt(sContentEnd - 1) === CR) {
        sContentEnd--;
        bContentEnd--;
      }
      const line = text.slice(sPos, sContentEnd);
      re.lastIndex = 0;
      if (re.test(line)) {
        re.lastIndex = 0;
        const replaced = line.replace(re, replacer);
        sink.append(buf, pendingFrom, bPos);   // untouched lines before it
        sink.appendString(replaced);
        pendingFrom = bContentEnd;             // its terminator follows, verbatim
      }
      if (sNl === -1) break;
      sPos = sNl + 1;
      bPos = bNl + 1;
    }
    sink.append(buf, pendingFrom, end);
  };

  for (;;) {
    if (dataLen === buf.length) {
      // The buffer holds a single unfinished line: make room for it.
      if (buf.length >= MAX_REGEX_LINE) {
        throw new Error('A line is too long (over 256 MB) for a regular-expression replace. The file was left unchanged.');
      }
      const bigger = Buffer.allocUnsafe(Math.min(MAX_REGEX_LINE, buf.length * 2));
      buf.copy(bigger, 0, 0, dataLen);
      buf = bigger;
    }
    const n = fs.readSync(src, buf, dataLen, buf.length - dataLen, filePos);
    filePos += n;
    dataLen += n;
    const final = n === 0;
    const end = final ? dataLen : buf.lastIndexOf(NL, dataLen - 1) + 1;
    if (end > 0) {
      processLines(end);
      if (end < dataLen) buf.copyWithin(0, end, dataLen);
      dataLen -= end;
    }
    if (final) return;
    progress(n, filePos);
  }
}

function run(): void {
  // File descriptors opened in a worker are closed by Node when the worker
  // exits or is terminated, so an abort never leaves a handle on the file
  // (which would block the rename on Windows).
  const src = fs.openSync(data.srcPath, 'r');
  let out = -1;
  try {
    // 'wx' = O_CREAT | O_EXCL: refuses to follow a pre-existing symlink/file.
    out = fs.openSync(data.tmpPath, 'wx', tmpCreateMode(data.attrs));
    applyTmpAttrsSync(out, data.attrs);
    const sink = new Sink(out, data.step);
    if (data.engine === 'literal') runLiteral(src, sink);
    else runRegex(src, sink);
    sink.flush();
    if (replacements > 0) {
      // On request: the bytes are on stable storage before the rename
      // makes them the file.
      if (data.durable) fs.fdatasyncSync(out);
      if (fs.fstatSync(out).size !== sink.written) {
        throw new Error('The file could not be written completely (disk full?). The original file is unchanged.');
      }
    }
    fs.closeSync(out);
    out = -1;
    const anchors = Float64Array.from(sink.anchors);
    port.postMessage(
      {
        type: 'done',
        replacements,
        size: sink.written,
        newlines: sink.newlines,
        lastByte: sink.lastByte,
        anchors,
      },
      [anchors.buffer]
    );
  } finally {
    if (out !== -1) { try { fs.closeSync(out); } catch { /* */ } }
    try { fs.closeSync(src); } catch { /* */ }
  }
}

try {
  run();
} catch (e: any) {
  const message = typeof e?.message === 'string' ? e.message : String(e);
  port.postMessage({ type: 'error', message, code: typeof e?.code === 'string' ? e.code : undefined });
}

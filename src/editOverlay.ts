import * as fs from 'fs';
import type { FileHandle } from 'fs/promises';
import { SparseLineIndex, IndexShift, LineHint } from './lineIndex';
import { LineRangeSet } from './lineRangeSet';
import {
  assertRegularFile,
  assertReplaceable,
  commitTmp,
  createTmp,
  discardTmp,
  resolveWriteTarget,
} from './atomicFile';

const EMPTY = Buffer.alloc(0);
const NL = 0x0a;

/** Position of a virtual line: an orig line (`insertOffset === -1`) or the
 *  `insertOffset`-th line inserted before `origLine`. */
export interface VirtualPos {
  origLine: number;
  insertOffset: number;
}

/** Complete, JSON-serializable state of an overlay. */
export interface OverlaySnapshot {
  patches: Array<[number, string]>;
  insertions: Array<[number, string[]]>;
  /** Deleted orig lines, as half-open `[start, end)` ranges. */
  deletions: Array<[number, number]>;
}

/** State of the overlay restricted to the orig keys `lo..hi` (inclusive).
 *  Restoring it undoes/redoes an edit in O(size of the edit). */
export interface OverlayDelta extends OverlaySnapshot {
  lo: number;
  hi: number;
}

export interface RangeEditResult {
  /** Where the inserted text ends. */
  caretLine: number;
  caretCol: number;
  /** Column of the first line where the edit starts (`fromCol`, clamped). */
  startCol: number;
  /** Overlay state of the touched keys before / after the edit. */
  before: OverlayDelta;
  after: OverlayDelta;
}

/** Raised by `replaceVirtualRange` when the lines at the ends of the range
 *  do not hold what the caller expected: nothing is changed. */
export class StaleRangeError extends Error {
  constructor() {
    super('The lines changed since this edit was made.');
  }
}

/**
 * Thrown by a line reader for a line too long to be loaded entirely:
 * `shown` is the part of it that is displayed. Such a line cannot be
 * edited (what is not loaded would be lost), only replaced as a whole.
 */
export class PartialLineError extends Error {
  constructor(readonly shown: string) {
    super('This line is too long to be edited here (it is displayed truncated). It was left unchanged.');
  }
}

export interface SaveOptions {
  /**
   * Called once the new content is completely written, right before it
   * is renamed over the file. The caller must release every handle it
   * holds on the file here: Windows refuses to replace a file that is
   * open anywhere, even for reading.
   */
  beforeCommit?: () => Promise<void>;
  /** Write the result to this path instead of replacing the file ("Save As"). */
  destination?: string;
  /**
   * Wait until the new content is on stable storage before it replaces
   * the file, so that a power cut leaves either the old file or the
   * complete new one. Costs the physical write of the whole file.
   */
  durable?: boolean;
}

export interface SaveResult {
  /** true → bytes were overwritten in place; nothing moved, the index is still exact. */
  inPlace: boolean;
  /**
   * Replaced byte ranges of the old file, to hand to `patchSparseIndex`.
   * `null` when the index cannot be patched and must be rebuilt.
   */
  shifts: IndexShift[] | null;
  /** Size of the file after the save. */
  newSize: number;
  /** Whether the file now ends with `\n`. */
  endsWithNewline: boolean;
}

interface PlannedEdit {
  /** Replaced byte range `[start, end)` of the source file. */
  start: number;
  end: number;
  data: Buffer;
  removedNl: number;
  addedNl: number;
  /** true for the content of a single edited line (in-place candidate). */
  patch: boolean;
}

/** Orig lines further apart than this are fetched with separate reads
 *  (reading across a multi-million-line deleted block would be absurd). */
const READ_MERGE_GAP = 256;

const COPY_CHUNK = 16 * 1024 * 1024;

/**
 * In-memory edits. For huge files we don't rewrite in place: we keep a
 * dictionary `lineNo -> new content`, the inserted lines, and the deleted
 * line ranges. On save the original file is copied in binary to a
 * temporary file with only the edited zones substituted, then atomically
 * renamed.
 *
 * RAM cost: O(number of edits) — not the file size, and not the number of
 * deleted lines either (deleting a 40 M-line selection is one range).
 */
export class EditOverlay {
  private patches = new Map<number, string>();
  /** Inserted lines: key = orig line index, lines are inserted just BEFORE
   *  this orig line. An entry can stay attached to a deleted orig line —
   *  the save emits insertions BEFORE the line at the same offset
   *  (zero-width edits sort before the line's own delete/patch). */
  private insertions = new Map<number, string[]>();
  private deletions = new LineRangeSet();

  /** Lazy cache of the sorted insertion keys and of the total number of
   *  inserted lines. Recomputed after any mutation of `insertions`. */
  private insKeysCache: number[] | null = null;
  private insTotalCache = 0;
  private invalidateCache() { this.insKeysCache = null; }

  private insKeys(): number[] {
    if (this.insKeysCache !== null) return this.insKeysCache;
    const keys = Array.from(this.insertions.keys()).sort((a, b) => a - b);
    let total = 0;
    for (const arr of this.insertions.values()) total += arr.length;
    this.insKeysCache = keys;
    this.insTotalCache = total;
    return keys;
  }

  isDirty(): boolean {
    return this.patches.size > 0 || this.insertions.size > 0 || this.deletions.size > 0;
  }

  setLine(line: number, content: string) {
    this.deletions.delete(line);
    this.patches.set(line, content);
  }

  deleteLine(line: number) {
    this.patches.delete(line);
    this.deletions.add(line);
  }

  insertBefore(line: number, content: string[]) {
    const existing = this.insertions.get(line);
    // concat, not push(...content): spreading a very large array overflows
    // the call stack.
    this.insertions.set(line, existing ? existing.concat(content) : content.slice());
    this.invalidateCache();
  }

  hasPatch(line: number): boolean { return this.patches.has(line); }
  getPatch(line: number): string | undefined { return this.patches.get(line); }
  /** Drops the patch of an orig line (the line shows its on-disk content again). */
  clearPatch(line: number): void { this.patches.delete(line); }
  isDeleted(line: number): boolean { return this.deletions.has(line); }
  /** true when lines were added or removed, i.e. when the numbering of the
   *  lines shown differs from the numbering on disk. */
  hasStructure(): boolean { return this.insertions.size > 0 || this.deletions.size > 0; }

  /** Content of the `offset`-th line inserted before `origLine`. */
  getInsertedLine(origLine: number, offset: number): string | undefined {
    const arr = this.insertions.get(origLine);
    return arr && offset >= 0 && offset < arr.length ? arr[offset] : undefined;
  }

  /** Replaces an inserted line in place. Returns false if it no longer exists. */
  setInsertedLine(origLine: number, offset: number, content: string): boolean {
    const arr = this.insertions.get(origLine);
    if (!arr || offset < 0 || offset >= arr.length) return false;
    arr[offset] = content;
    return true;
  }

  /** Apply the overlay to raw lines read at offset `start`. */
  applyToRange(start: number, lines: string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const idx = start + i;
      const ins = this.insertions.get(idx);
      if (ins) for (let k = 0; k < ins.length; k++) out.push(ins[k]);
      if (this.deletions.has(idx)) continue;
      const patched = this.patches.get(idx);
      out.push(patched !== undefined ? patched : lines[i]);
    }
    return out;
  }

  // ---- Virtual line API ------------------------------------------------
  // The webview talks in "virtual line indices" (i.e. line numbers AFTER
  // the overlay has been applied). The overlay maps each virtual line to
  // either:
  //   - { origLine, insertOffset: -1 }: an unmodified or patched orig line.
  //   - { origLine, insertOffset: k>=0 }: the k-th line of insertions[origLine].
  //
  // `virtualLineCount` is the total of orig lines (minus deletions, plus
  // insertions). Every walk is O(k) where k = number of insertion keys +
  // deleted ranges — never O(file) and never O(deleted lines).

  virtualLineCount(origTotal: number): number {
    this.insKeys();
    return origTotal + this.insTotalCache - this.deletions.size;
  }

  /**
   * Calls `visit(origLine, insertOffset)` for every virtual line of
   * `[vStart, vEnd)`, in order, in a single pass over the edits.
   */
  private walk(
    vStart: number,
    vEnd: number,
    origTotal: number,
    visit: (origLine: number, insertOffset: number) => void
  ): void {
    if (!(vEnd > vStart) || vEnd <= 0) return;
    if (vStart < 0) vStart = 0;
    const keys = this.insKeys();
    const dels = this.deletions;
    const nK = keys.length;
    const nD = dels.rangeCount;
    let o = 0;   // next orig line not yet accounted for
    let v = 0;   // virtual index of the next line produced
    let ki = 0;
    let di = 0;

    for (;;) {
      const kIns = ki < nK ? keys[ki] : Infinity;
      const dS = di < nD ? dels.startAt(di) : Infinity;
      const L = kIns < dS ? kIns : dS;

      // Unchanged orig lines [o, min(L, origTotal)) map 1:1.
      const plainEnd = L < origTotal ? L : origTotal;
      if (plainEnd > o) {
        const count = plainEnd - o;
        if (v + count > vStart) {
          const a = v > vStart ? v : vStart;
          const b = v + count < vEnd ? v + count : vEnd;
          for (let x = a; x < b; x++) visit(o + (x - v), -1);
          if (v + count >= vEnd) return;
        }
        v += count;
        o = plainEnd;
      }
      if (L === Infinity) return;

      // Lines inserted BEFORE orig L.
      if (kIns === L) {
        const count = this.insertions.get(L)!.length;
        if (v + count > vStart) {
          const a = v > vStart ? v : vStart;
          const b = v + count < vEnd ? v + count : vEnd;
          for (let x = a; x < b; x++) visit(L, x - v);
          if (v + count >= vEnd) return;
        }
        v += count;
        ki++;
      }

      // Deleted range starting at L: its orig lines produce nothing, but
      // insertions attached to lines inside it still do.
      if (dS === L) {
        const e = dels.endAt(di);
        while (ki < nK && keys[ki] < e) {
          const key = keys[ki];
          const count = this.insertions.get(key)!.length;
          if (v + count > vStart) {
            const a = v > vStart ? v : vStart;
            const b = v + count < vEnd ? v + count : vEnd;
            for (let x = a; x < b; x++) visit(key, x - v);
            if (v + count >= vEnd) return;
          }
          v += count;
          ki++;
        }
        if (e > o) o = e;
        di++;
      }
    }
  }

  /** Resolves a virtual line index to an (origLine, insertOffset) pair.
   *  Returns null if the index is out of range. O(k). */
  virtualToOrig(virtualLine: number, origTotal: number): VirtualPos | null {
    if (!(virtualLine >= 0)) return null;
    if (this.insertions.size === 0 && this.deletions.size === 0) {
      // Fast path (typing in existing lines): the mapping is the identity.
      return virtualLine < origTotal ? { origLine: virtualLine, insertOffset: -1 } : null;
    }
    const found: VirtualPos[] = [];
    this.walk(virtualLine, virtualLine + 1, origTotal, (origLine, insertOffset) => {
      found.push({ origLine, insertOffset });
    });
    return found.length > 0 ? found[0] : null;
  }

  /** Reads a virtual line, fetching the underlying orig content via the
   *  callback when the line is unmodified. Used by single-line edits in
   *  customEditor (edit / editRange handlers). */
  async readVirtualLine(
    virtualLine: number,
    origTotal: number,
    readOrig: (origLine: number) => Promise<string>
  ): Promise<string> {
    const pos = this.virtualToOrig(virtualLine, origTotal);
    if (!pos) throw new Error(`virtual line ${virtualLine} out of range`);
    return this.readPos(pos, readOrig);
  }

  private async readPos(pos: VirtualPos, readOrig: (origLine: number) => Promise<string>): Promise<string> {
    if (pos.insertOffset >= 0) {
      const arr = this.insertions.get(pos.origLine);
      if (!arr || pos.insertOffset >= arr.length) throw new Error('inconsistent overlay');
      return arr[pos.insertOffset];
    }
    const patched = this.patches.get(pos.origLine);
    if (patched !== undefined) return patched;
    return readOrig(pos.origLine);
  }

  /** Builds an array of virtual line strings for [virtualStart, virtualEnd).
   *  `readOrigRange(start, count)` reads `count` orig lines starting at
   *  `start` from the file. It is called once per run of orig lines that
   *  are actually displayed (one run in the common case), so a deleted
   *  block sitting inside the window is never read.
   *
   *  The overlay is consulted synchronously, before any I/O: the result is
   *  a consistent picture of the document at the time of the call even if
   *  an edit lands while the read is in flight. */
  async applyToVirtualRange(
    virtualStart: number,
    virtualEnd: number,
    origTotal: number,
    readOrigRange: (origStart: number, count: number) => Promise<string[]>
  ): Promise<string[]> {
    if (virtualEnd <= virtualStart) return [];
    const out: string[] = [];
    const needAt: number[] = [];    // index in `out` waiting for file content
    const needOrig: number[] = [];  // matching orig line (ascending)
    this.walk(virtualStart, virtualEnd, origTotal, (origLine, insertOffset) => {
      if (insertOffset >= 0) {
        const arr = this.insertions.get(origLine);
        out.push((arr && arr[insertOffset]) ?? '');
        return;
      }
      const patched = this.patches.get(origLine);
      if (patched !== undefined) {
        out.push(patched);
      } else {
        needAt.push(out.length);
        needOrig.push(origLine);
        out.push('');
      }
    });

    let runStart = 0;
    for (let k = 1; k <= needOrig.length; k++) {
      if (k < needOrig.length && needOrig[k] - needOrig[k - 1] <= READ_MERGE_GAP) continue;
      const first = needOrig[runStart];
      const last = needOrig[k - 1];
      const lines = await readOrigRange(first, last - first + 1);
      for (let j = runStart; j < k; j++) {
        const s = lines[needOrig[j] - first];
        if (s !== undefined) out[needAt[j]] = s;
      }
      runStart = k;
    }
    return out;
  }

  /** Replaces the virtual range [(fromLine, fromCol), (toLine, toCol)]
   *  (closed range, i.e. the chars from fromCol up to and including toCol-1
   *  on toLine) by `replacement`, which may itself contain newlines.
   *
   *  Returns the new caret position (where the inserted text ends) and the
   *  before/after state of the touched part of the overlay (undo/redo).
   *  `expect`, when given, is what the caller believes the first and last
   *  line of the range contain: a `StaleRangeError` is raised otherwise.
   *  Mutates patches/insertions/deletions accordingly so a subsequent
   *  save() emits the right bytes.
   *
   *  The work is proportional to the number of *edits* inside the range,
   *  not to the number of lines it spans: selecting the whole of a
   *  40 M-line file and pressing Delete is one deleted range. */
  async replaceVirtualRange(
    origTotal: number,
    fromLine: number, fromCol: number,
    toLine: number, toCol: number,
    replacement: string,
    readOrig: (origLine: number) => Promise<string>,
    expect?: { from?: string; to?: string }
  ): Promise<RangeEditResult> {
    if (toLine < fromLine || (toLine === fromLine && toCol < fromCol)) {
      throw new Error('invalid range');
    }
    const fromEnd = await this.readRangeEnd(fromLine, origTotal, readOrig);
    const toEnd = (fromLine === toLine) ? fromEnd : await this.readRangeEnd(toLine, origTotal, readOrig);
    const fromText = fromEnd.text;
    const toText = toEnd.text;
    if (expect) {
      // The caller computed the edit from these two lines: it only makes
      // sense if they still read the same.
      if (expect.from !== undefined && expect.from !== fromText) throw new StaleRangeError();
      if (expect.to !== undefined && expect.to !== toText) throw new StaleRangeError();
    }
    // Nothing of a partially loaded line can be kept: the range must take
    // it whole (from its first column, or through the end of what is shown).
    if (fromEnd.partial && fromCol > 0) throw fromEnd.partial;
    if (toEnd.partial && toCol < toText.length) throw toEnd.partial;
    const before = fromText.slice(0, Math.min(fromCol, fromText.length));
    const after = toText.slice(Math.min(toCol, toText.length));
    const newLines = (before + replacement + after).split('\n');

    // Resolve both ends AFTER the reads and BEFORE any mutation: from here
    // on everything is synchronous.
    const first = this.virtualToOrig(fromLine, origTotal);
    const last = (fromLine === toLine) ? first : this.virtualToOrig(toLine, origTotal);
    if (!first || !last) throw new Error('range out of bounds');
    const o1 = first.origLine;
    const i1 = first.insertOffset;
    const o2 = last.origLine;
    const i2 = last.insertOffset;

    // Every key this edit can touch lies in [o1, max(o2, o1 + 1)].
    const lo = o1;
    const hi = Math.max(o2, o1 + 1);
    const beforeDelta = this.captureDelta(lo, hi);

    try {
      this.applyRangeEdit(o1, i1, o2, i2, newLines);
    } catch (e) {
      // Never leave the overlay half-edited.
      this.restoreDelta(beforeDelta);
      throw e;
    }
    this.invalidateCache();

    const caretLine = fromLine + (newLines.length - 1);
    const caretCol = newLines[newLines.length - 1].length - after.length;
    return { caretLine, caretCol, startCol: before.length, before: beforeDelta, after: this.captureDelta(lo, hi) };
  }

  /** An end line of a range edit. A partially loaded line is not an error
   *  yet: it is fine as long as the edit keeps nothing of it. */
  private async readRangeEnd(
    virtualLine: number,
    origTotal: number,
    readOrig: (origLine: number) => Promise<string>
  ): Promise<{ text: string; partial?: PartialLineError }> {
    try {
      return { text: await this.readVirtualLine(virtualLine, origTotal, readOrig) };
    } catch (e) {
      if (e instanceof PartialLineError) return { text: e.shown, partial: e };
      throw e;
    }
  }

  /** Mutation part of `replaceVirtualRange`: `first` = (o1, i1) receives
   *  newLines[0], everything after it up to and including `last` = (o2, i2)
   *  is dropped, and newLines[1..] are inserted right after `first`. */
  private applyRangeEdit(o1: number, i1: number, o2: number, i2: number, newLines: string[]): void {
    // Step 1: replace the from line content with newLines[0].
    if (i1 === -1) {
      this.deletions.delete(o1);
      this.patches.set(o1, newLines[0]);
    } else {
      const arr = this.insertions.get(o1);
      if (arr) arr[i1] = newLines[0];
    }

    // Step 2: drop every virtual line after `first` up to and including
    // `last`. In virtual order a key L contributes insertions[L][0..n)
    // and then the orig line L itself.
    if (o1 === o2) {
      if (i1 >= 0) {
        const arr = this.insertions.get(o1);
        if (arr) {
          if (i2 >= 0) {
            arr.splice(i1 + 1, i2 - i1);
          } else {
            arr.length = Math.min(arr.length, i1 + 1);
            this.dropOrig(o1, o1 + 1);
          }
        }
      }
      // i1 === -1 with o1 === o2 means first === last: nothing to drop.
    } else {
      if (i1 >= 0) {
        // Rest of the lines inserted before o1, then o1 itself.
        const arr = this.insertions.get(o1);
        if (arr) arr.length = Math.min(arr.length, i1 + 1);
        this.dropOrig(o1, o1 + 1);
      }
      // Everything attached to the keys strictly between o1 and o2.
      if (o2 > o1 + 1) {
        for (const k of this.insertions.keys()) {
          if (k > o1 && k < o2) this.insertions.delete(k);
        }
        this.dropOrig(o1 + 1, o2);
      }
      if (i2 >= 0) {
        const arr = this.insertions.get(o2);
        if (arr) {
          arr.splice(0, i2 + 1);
          if (arr.length === 0) this.insertions.delete(o2);
        }
      } else {
        this.insertions.delete(o2);
        this.dropOrig(o2, o2 + 1);
      }
    }

    // Step 3: insert newLines[1..] right after the from line in virtual
    // order. The anchor depends on whether the from line was an orig line
    // or an inserted line:
    //   - orig line L → push the new lines at the FRONT of insertions[L+1]
    //     so they precede whatever was already inserted before orig L+1.
    //   - inserted line at insertions[L][offset] → splice them at offset+1
    //     inside the same array (they appear immediately after the from
    //     line in virtual order).
    if (newLines.length > 1) {
      const tail = newLines.slice(1);
      if (i1 === -1) {
        const target = o1 + 1;
        const existing = this.insertions.get(target);
        this.insertions.set(target, existing ? tail.concat(existing) : tail);
      } else {
        const arr = this.insertions.get(o1);
        if (arr) {
          this.insertions.set(o1, arr.slice(0, i1 + 1).concat(tail, arr.slice(i1 + 1)));
        } else {
          // Should not happen — `first` pointed at an inserted line.
          this.insertions.set(o1, tail);
        }
      }
    }

  }

  /** Marks the orig lines `[start, end)` deleted and forgets their patches. */
  private dropOrig(start: number, end: number): void {
    if (end - start === 1) {
      this.patches.delete(start);
    } else {
      for (const k of this.patches.keys()) {
        if (k >= start && k < end) this.patches.delete(k);
      }
    }
    this.deletions.addRange(start, end);
  }

  private captureDelta(lo: number, hi: number): OverlayDelta {
    const patches: Array<[number, string]> = [];
    for (const [k, v] of this.patches) {
      if (k >= lo && k <= hi) patches.push([k, v]);
    }
    const insertions: Array<[number, string[]]> = [];
    for (const [k, v] of this.insertions) {
      if (k >= lo && k <= hi) insertions.push([k, v.slice()]);
    }
    return { lo, hi, patches, insertions, deletions: this.deletions.clipped(lo, hi + 1) };
  }

  /** Puts the keys `delta.lo..delta.hi` back in the captured state. */
  restoreDelta(delta: OverlayDelta): void {
    const { lo, hi } = delta;
    for (const k of this.patches.keys()) {
      if (k >= lo && k <= hi) this.patches.delete(k);
    }
    for (const k of this.insertions.keys()) {
      if (k >= lo && k <= hi) this.insertions.delete(k);
    }
    this.deletions.removeRange(lo, hi + 1);
    for (const [k, v] of delta.patches) this.patches.set(k, v);
    for (const [k, v] of delta.insertions) this.insertions.set(k, v.slice());
    for (const [s, e] of delta.deletions) this.deletions.addRange(s, e);
    this.invalidateCache();
  }

  reset() {
    this.patches.clear();
    this.insertions.clear();
    this.deletions.clear();
    this.invalidateCache();
  }

  /** Deep, JSON-serializable copy of the whole overlay (backups). Cost is
   *  O(number of edits), not O(file size). */
  _snapshot(): OverlaySnapshot {
    return {
      patches: Array.from(this.patches.entries()),
      insertions: Array.from(this.insertions.entries()).map(([k, v]) => [k, v.slice()] as [number, string[]]),
      deletions: this.deletions.toArray(),
    };
  }

  _restore(snap: OverlaySnapshot) {
    this.patches.clear();
    this.insertions.clear();
    this.deletions.clear();
    for (const [k, v] of snap.patches) this.patches.set(k, v);
    for (const [k, v] of snap.insertions) this.insertions.set(k, v.slice());
    for (const [s, e] of snap.deletions) this.deletions.addRange(s, e);
    this.invalidateCache();
  }

  /**
   * Optimized file rewrite.
   *
   * The edits are first turned into a list of replaced byte ranges (the
   * *plan*). Two paths then exist:
   *
   *  1. **"In-place" fast path (pwrite)**: if all edits are `setLine` AND
   *     each new line has exactly the same number of bytes as the original,
   *     we only write the changed bytes in place (`pwrite`). No file copy,
   *     no inode change → the caller can skip reindexing. Cost ≈ O(size of
   *     edits), often a few ms even for 2 GB.
   *
   *  2. **General "surgical binary rewrite"**: the file is copied in pure
   *     binary (16 MB buffers, ping-pong I/O) to a temporary file,
   *     substituting only the modified zones, then renamed over the
   *     original. No UTF-8 decoding of unchanged regions.
   *
   * Either way every line keeps the terminator it had on disk (`\n` or
   * `\r\n`) and inserted lines take the terminator of their neighbour. A
   * last line without terminator stays without one when it is edited or
   * when lines are added after it (the new last line is then the one
   * without terminator).
   *
   * Returns:
   *  - `inPlace`: true → the index is rigorously valid (no byte moved).
   *    The caller can skip reindexing entirely.
   *  - `shifts`: if non-null → the replaced ranges to hand to
   *    `patchSparseIndex`, which updates the index in O(anchors) instead
   *    of a full rebuild (O(file size)) — for single-line edits and for
   *    inserted/deleted lines alike.
   *  - `shifts === null`: the index cannot be patched (the file grew on
   *    disk behind our back); the caller must rebuild it.
   */
  async save(
    filePath: string,
    index: SparseLineIndex,
    onProgress?: (bytesProcessed: number, totalBytes: number) => void,
    opts: SaveOptions = {}
  ): Promise<SaveResult> {
    const saveAs = opts.destination !== undefined;
    if (!saveAs && !this.isDirty()) {
      return { inPlace: false, shifts: [], newSize: index.eofOffset, endsWithNewline: !index.hasTrailingLine };
    }

    const source = await resolveWriteTarget(filePath);
    const src = await fs.promises.open(source.path, 'r');
    let srcOpen = true;
    try {
      const srcStat = await src.stat();
      const srcSize = srcStat.size;
      if (srcSize < index.eofOffset) {
        throw new Error('The file was truncated on disk since it was opened. Reopen it before saving.');
      }
      const edits = await this.planEdits(index, src);

      // Fast path: try in-place writing.
      if (!saveAs && canWriteInPlace(edits)) {
        // Opening the file for writing is the permission check here.
        assertRegularFile(source);
        await src.close();
        srcOpen = false;
        await writeInPlace(source.path, edits);
        // Progress: fast path → we report 100% directly.
        if (onProgress) onProgress(index.totalBytes, index.totalBytes);
        return { inPlace: true, shifts: [], newSize: srcSize, endsWithNewline: !index.hasTrailingLine };
      }

      // General path.
      const target = saveAs ? await resolveWriteTarget(opts.destination!) : source;
      await assertReplaceable(target);

      let expectedSize = srcSize;
      const shifts: IndexShift[] = [];
      for (const e of edits) {
        const deltaBytes = e.data.length - (e.end - e.start);
        const deltaLines = e.addedNl - e.removedNl;
        expectedSize += deltaBytes;
        if (deltaBytes !== 0 || deltaLines !== 0) {
          shifts.push({ start: e.start, end: e.end, deltaBytes, deltaLines });
        }
      }

      const { tmpPath, handle: dst } = await createTmp(target);
      let dstOpen = true;
      let lastByte = -1;
      try {
        lastByte = await copyWithEdits(src, dst, edits, srcSize, onProgress);
        // On request, the bytes are put on stable storage BEFORE the
        // rename makes them the file: a power cut shortly after the save
        // can then never leave a truncated or zero-filled file in place
        // of both the old and the new content.
        if (opts.durable) await dst.datasync();
        const written = (await dst.stat()).size;
        if (written !== expectedSize) {
          throw new Error('The file could not be written completely (disk full?). The original file is unchanged.');
        }
        await dst.close();
        dstOpen = false;
        if (opts.beforeCommit) await opts.beforeCommit();
        // Close the source file before renaming. On Windows, `rename` over
        // an open file fails with EPERM (POSIX is fine, but we need to be
        // portable).
        await src.close();
        srcOpen = false;
        await commitTmp(tmpPath, target.path, !!opts.durable);
      } catch (e) {
        if (dstOpen) await dst.close().catch(() => undefined);
        await discardTmp(tmpPath);
        throw e;
      }

      // The file grew behind our back: the copy kept the extra tail, but
      // the index knows nothing about it.
      const patchable = srcSize === index.eofOffset;
      let endsWithNewline: boolean;
      if (expectedSize === 0) endsWithNewline = false;
      else if (lastByte >= 0) endsWithNewline = lastByte === NL;
      else endsWithNewline = !index.hasTrailingLine;
      return { inPlace: false, shifts: patchable ? shifts : null, newSize: expectedSize, endsWithNewline };
    } finally {
      if (srcOpen) await src.close().catch(() => undefined);
    }
  }

  /**
   * Turns the overlay into a sorted list of non-overlapping byte edits.
   *
   * Line offsets are resolved in ascending order, each lookup starting
   * from the previous result, so a cluster of edits costs one index scan.
   * A deleted range costs two lookups however many lines it spans.
   */
  private async planEdits(index: SparseLineIndex, src: FileHandle): Promise<PlannedEdit[]> {
    const total = index.totalLines;
    const eof = index.eofOffset;
    const bare = index.hasTrailingLine;

    const INSERT = 0, DELETE = 1, PATCH = 2;
    interface Item { line: number; kind: number; end: number }
    const items: Item[] = [];

    // Insertions, merged per target line (a key past the end means "append").
    const insAt = new Map<number, string[]>();
    const insLines: number[] = [];
    for (const key of this.insKeys()) {
      const arr = this.insertions.get(key);
      if (!arr || arr.length === 0) continue;
      const line = key < 0 ? 0 : (key > total ? total : key);
      const existing = insAt.get(line);
      if (existing) {
        insAt.set(line, existing.concat(arr));
      } else {
        insAt.set(line, arr);
        insLines.push(line);
        items.push({ line, kind: INSERT, end: line });
      }
    }

    // Deleted ranges, split at the insertion points that fall inside them
    // (their lines must be written at that exact offset).
    const dels = this.deletions;
    let ip = 0;
    for (let i = 0; i < dels.rangeCount; i++) {
      let s = Math.max(0, dels.startAt(i));
      const e = Math.min(total, dels.endAt(i));
      if (e <= s) continue;
      while (ip < insLines.length && insLines[ip] <= s) ip++;
      while (ip < insLines.length && insLines[ip] < e) {
        items.push({ line: s, kind: DELETE, end: insLines[ip] });
        s = insLines[ip];
        ip++;
      }
      items.push({ line: s, kind: DELETE, end: e });
    }

    for (const line of this.patches.keys()) {
      if (line < 0 || line >= total || dels.has(line)) continue; // deletion takes precedence
      items.push({ line, kind: PATCH, end: line + 1 });
    }

    // Insertions come first at a given line: they are written before it.
    items.sort((a, b) => a.line - b.line || a.kind - b.kind);

    const edits: PlannedEdit[] = [];
    let hint: LineHint | undefined;
    let firstLineEol: string | null = null;
    const eolAt = async (offset: number): Promise<string> => {
      // Terminator of the line that ends right before `offset`.
      if (offset > 0) {
        const probe = Buffer.allocUnsafe(2);
        const from = Math.max(0, offset - 2);
        const { bytesRead } = await src.read(probe, 0, offset - from, from);
        if (bytesRead > 0 && probe[bytesRead - 1] === NL) {
          return bytesRead === 2 && probe[0] === 0x0d ? '\r\n' : '\n';
        }
      }
      // No line before (top of file), or the previous line has no
      // terminator (appending after a last line without newline): use the
      // convention of the first line of the file.
      if (firstLineEol === null) {
        firstLineEol = '\n';
        if (total > 0) {
          const span = await index.lineSpan(0, src);
          if (span.next - span.contentEnd === 2) firstLineEol = '\r\n';
        }
      }
      return firstLineEol;
    };

    for (const it of items) {
      if (it.kind === INSERT) {
        const lines = insAt.get(it.line)!;
        const atEof = it.line >= total;
        const offset = atEof ? eof : await index.offsetOfLine(it.line, src, hint);
        if (!atEof) hint = { line: it.line, offset };
        const eol = await eolAt(offset);
        let text: string;
        if (atEof && bare) {
          // The file does not end with a newline. Give the last line the
          // terminator it lacks (unless that line is being deleted) and
          // keep the new last line without one.
          const lastSurvives = !dels.has(total - 1);
          text = (lastSurvives ? eol : '') + lines.join(eol);
        } else {
          text = lines.join(eol) + eol;
        }
        const data = Buffer.from(text, 'utf8');
        edits.push({ start: offset, end: offset, data, removedNl: 0, addedNl: countNewlinesIn(data), patch: false });
      } else if (it.kind === DELETE) {
        const start = await index.offsetOfLine(it.line, src, hint);
        hint = { line: it.line, offset: start };
        const toEof = it.end >= total;
        const end = toEof ? eof : await index.offsetOfLine(it.end, src, hint);
        if (!toEof) hint = { line: it.end, offset: end };
        // Every deleted line takes its `\n` with it, except a last line
        // that never had one.
        const removedNl = (it.end - it.line) - (toEof && bare ? 1 : 0);
        edits.push({ start, end, data: EMPTY, removedNl, addedNl: 0, patch: false });
      } else {
        const content = this.patches.get(it.line);
        if (content === undefined) continue;
        const span = await index.lineSpan(it.line, src, hint);
        hint = it.line + 1 < total
          ? { line: it.line + 1, offset: span.next }
          : { line: it.line, offset: span.start };
        // Only the content is replaced: the line keeps its own terminator.
        const data = Buffer.from(content, 'utf8');
        edits.push({
          start: span.start, end: span.contentEnd, data,
          removedNl: 0, addedNl: countNewlinesIn(data), patch: true,
        });
      }
    }

    // Defensive: a plan with overlapping or unordered ranges must never
    // reach the disk.
    edits.sort((a, b) => a.start - b.start || (a.end - a.start) - (b.end - b.start));
    for (let i = 1; i < edits.length; i++) {
      if (edits[i].start < edits[i - 1].end) throw new Error('Internal error: inconsistent edit plan.');
    }
    for (const e of edits) {
      if (e.start < 0 || e.end < e.start || e.end > eof) throw new Error('Internal error: edit out of bounds.');
    }
    return edits;
  }
}

function countNewlinesIn(buf: Buffer): number {
  let n = 0;
  let p = buf.indexOf(NL);
  while (p !== -1) {
    n++;
    p = buf.indexOf(NL, p + 1);
  }
  return n;
}

/** All edits are same-length single-line contents: nothing moves. */
function canWriteInPlace(edits: PlannedEdit[]): boolean {
  if (edits.length === 0) return false;
  for (const e of edits) {
    if (!e.patch || e.addedNl !== 0 || e.data.length !== e.end - e.start) return false;
  }
  return true;
}

/**
 * Fast path: edits are only `setLine` + byte-equivalent → `pwrite`
 * each line at the right offset, without copying the file.
 */
async function writeInPlace(filePath: string, edits: PlannedEdit[]): Promise<void> {
  const rw = await fs.promises.open(filePath, 'r+');
  try {
    for (const e of edits) {
      if (e.data.length > 0) await writeFully(rw, e.data, e.start);
    }
    // The size does not change: flushing the data is all it takes (and
    // costs about half of a full fsync on a journaling file system).
    await rw.datasync();
  } finally {
    await rw.close();
  }
}

/** Loops until every byte is written. A short write (disk full, quota) is
 *  an error — never a silently truncated file. */
async function writeFully(handle: FileHandle, buf: Buffer, position: number | null = null): Promise<void> {
  let off = 0;
  while (off < buf.length) {
    const { bytesWritten } = await handle.write(buf, off, buf.length - off, position === null ? null : position + off);
    if (!(bytesWritten > 0)) throw new Error('Write failed (no space left on device?).');
    off += bytesWritten;
  }
}

/** Reads `length` bytes at `position`. A read may legitimately return less
 *  than asked (network file systems): keep going, and only come back short
 *  at the real end of the file. */
async function readFully(handle: FileHandle, buf: Buffer, length: number, position: number): Promise<number> {
  let got = 0;
  while (got < length) {
    const { bytesRead } = await handle.read(buf, got, length - got, position + got);
    if (!(bytesRead > 0)) break;
    got += bytesRead;
  }
  return got;
}

async function writePieces(handle: FileHandle, pieces: Buffer[]): Promise<void> {
  if (pieces.length === 0) return;
  if (pieces.length === 1) return writeFully(handle, pieces[0]);
  let total = 0;
  for (const p of pieces) total += p.length;
  const { bytesWritten } = await handle.writev(pieces);
  if (bytesWritten === total) return;
  if (!(bytesWritten >= 0)) throw new Error('Write failed (no space left on device?).');
  // Short gathered write: finish what is left, piece by piece.
  let skip = bytesWritten;
  for (const p of pieces) {
    if (skip >= p.length) { skip -= p.length; continue; }
    await writeFully(handle, skip > 0 ? p.subarray(skip) : p);
    skip = 0;
  }
}

/**
 * Surgical binary copy of `src` to `dst` with `edits` applied.
 *
 *  - **I/O pipeline**: ping-pong of two 16 MB buffers. While one buffer is
 *    being written, the next source window is already being read into the
 *    other one.
 *  - Each window is written with one gathered write (`writev`) of
 *    [source bytes | replacement | source bytes | …]: no copy into an
 *    intermediate buffer and one system call per window however many
 *    edits it holds.
 *  - Replaced/deleted source ranges are never read.
 *  - No UTF-8 decoding, no string concatenation.
 *
 * Returns the last byte written (-1 if nothing was written).
 */
async function copyWithEdits(
  src: FileHandle,
  dst: FileHandle,
  edits: PlannedEdit[],
  srcSize: number,
  onProgress?: (bytesProcessed: number, totalBytes: number) => void
): Promise<number> {
  const bufA = Buffer.allocUnsafe(Math.min(COPY_CHUNK, Math.max(1, srcSize)));
  const bufB = srcSize > bufA.length ? Buffer.allocUnsafe(bufA.length) : bufA;
  const chunk = bufA.length;

  interface Batch {
    read: Promise<number> | null;
    expected: number;
    build: () => Buffer[];
    endCursor: number;
  }

  let cursor = 0; // next source byte to consume
  let ei = 0;     // next edit to apply

  const planBatch = (buf: Buffer): Batch | null => {
    // Edits sitting exactly at the cursor: emit their data, skip what they replace.
    const head: Buffer[] = [];
    while (ei < edits.length && edits[ei].start <= cursor) {
      const e = edits[ei++];
      if (e.data.length > 0) head.push(e.data);
      if (e.end > cursor) cursor = e.end;
    }
    if (cursor >= srcSize) {
      if (head.length === 0) return null;
      return { read: null, expected: 0, build: () => head, endCursor: cursor };
    }
    const winStart = cursor;
    let winEnd = Math.min(srcSize, winStart + chunk);
    // [from, to) are offsets inside the window; `data` follows the slice.
    const segs: Array<{ from: number; to: number; data: Buffer | null }> = [];
    let c = winStart;
    let cut = false;
    while (ei < edits.length && edits[ei].start < winEnd) {
      const e = edits[ei++];
      segs.push({ from: c - winStart, to: e.start - winStart, data: e.data.length > 0 ? e.data : null });
      c = e.end;
      if (c >= winEnd) {
        // Nothing past this edit is needed from this window: do not read it.
        winEnd = e.start;
        cut = true;
        break;
      }
    }
    if (!cut) {
      segs.push({ from: c - winStart, to: winEnd - winStart, data: null });
      c = winEnd;
    }
    cursor = c;
    const expected = winEnd - winStart;
    const read = readFully(src, buf, expected, winStart);
    // If a write fails while this read is still in flight, nobody awaits it.
    read.catch(() => undefined);
    return {
      read,
      expected,
      endCursor: cursor,
      build: () => {
        const pieces = head;
        for (const s of segs) {
          if (s.to > s.from) pieces.push(buf.subarray(s.from, s.to));
          if (s.data) pieces.push(s.data);
        }
        return pieces;
      },
    };
  };

  let lastByte = -1;
  let lastReport = 0;
  let useA = true;
  let cur = planBatch(bufA);
  while (cur) {
    if (cur.read) {
      const bytesRead = await cur.read;
      if (bytesRead !== cur.expected) {
        throw new Error('Unexpected end of file while saving: the file changed on disk. The original file is unchanged.');
      }
    }
    const pieces = cur.build();
    // Start the next read BEFORE the current write → I/O in parallel.
    useA = !useA;
    const next = planBatch(useA ? bufA : bufB);
    await writePieces(dst, pieces);
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      if (p.length > 0) { lastByte = p[p.length - 1]; break; }
    }
    if (onProgress && cur.endCursor - lastReport > (1 << 20)) {
      lastReport = cur.endCursor;
      onProgress(Math.min(cur.endCursor, srcSize), srcSize);
    }
    cur = next;
  }
  if (onProgress) onProgress(srcSize, srcSize);
  return lastByte;
}

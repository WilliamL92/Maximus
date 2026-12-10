import { LineRangeSet } from "./LineRangeSet";

/** A frozen copy of the overlay, for backups; deleted lines as [start, end). */
export interface OverlaySnapshot {
  patches: Array<[number, string]>;
  insertions: Array<[number, string[]]>;
  deletions: Array<[number, number]>;
}

/** The overlay on the keys lo..hi included: restoring it undoes or redoes
 *  one edit in O(size of the edit). */
export interface OverlayDelta extends OverlaySnapshot {
  lo: number;
  hi: number;
}

function inKeys(key: number, lo: number, hi: number): boolean {
  return key >= lo && key <= hi;
}

/** The unsaved edits of a document, keyed by original line number: memory
 *  grows with the edits, never with the file nor with the deleted lines.
 *  The overlay's own modules work on the three collections directly and
 *  call `changed` after touching `insertions`. */
export class EditOverlay {
  /** Rewritten original lines. */
  readonly patches = new Map<number, string>();
  /** Lines inserted just before an original line, deleted or not: the
   *  save writes them at that line's offset. */
  readonly insertions = new Map<number, string[]>();
  readonly deletions = new LineRangeSet();
  private keys: number[] | null = null;
  private inserted = 0;

  isDirty(): boolean {
    return this.patches.size > 0 || this.insertions.size > 0 || this.deletions.size > 0;
  }

  /** Lines were added or removed: the numbering shown is not the file's. */
  hasStructure(): boolean {
    return this.insertions.size > 0 || this.deletions.size > 0;
  }

  patchOf(line: number): string | undefined {
    return this.patches.get(line);
  }

  isDeleted(line: number): boolean {
    return this.deletions.has(line);
  }

  insertedLine(origLine: number, offset: number): string | undefined {
    const lines = this.insertions.get(origLine);
    return lines && offset >= 0 && offset < lines.length ? lines[offset] : undefined;
  }

  /** Rewrites an inserted line; false when it no longer exists. */
  setInsertedLine(origLine: number, offset: number, content: string): boolean {
    const lines = this.insertions.get(origLine);
    if (!lines || offset < 0 || offset >= lines.length) return false;
    lines[offset] = content;
    return true;
  }

  setLine(line: number, content: string): void {
    this.deletions.delete(line);
    this.patches.set(line, content);
  }

  /** The line shows what the file holds again. */
  clearPatch(line: number): void {
    this.patches.delete(line);
  }

  /** The keys of `insertions`, sorted; cached until `changed`. */
  insertionKeys(): readonly number[] {
    if (this.keys) return this.keys;
    this.keys = [...this.insertions.keys()].sort((a, b) => a - b);
    this.inserted = 0;
    for (const lines of this.insertions.values()) this.inserted += lines.length;
    return this.keys;
  }

  virtualLineCount(originalTotal: number): number {
    this.insertionKeys();
    return originalTotal + this.inserted - this.deletions.size;
  }

  changed(): void {
    this.keys = null;
  }

  reset(): void {
    this.patches.clear();
    this.insertions.clear();
    this.deletions.clear();
    this.changed();
  }

  snapshot(): OverlaySnapshot {
    const { patches, insertions, deletions } = this.captureDelta(-Infinity, Infinity);
    return { patches, insertions, deletions };
  }

  restore(snapshot: OverlaySnapshot): void {
    this.reset();
    this.restoreDelta({ ...snapshot, lo: -Infinity, hi: Infinity });
  }

  captureDelta(lo: number, hi: number): OverlayDelta {
    const patches: Array<[number, string]> = [];
    for (const [key, content] of this.patches) if (inKeys(key, lo, hi)) patches.push([key, content]);
    const insertions: Array<[number, string[]]> = [];
    for (const [key, lines] of this.insertions) if (inKeys(key, lo, hi)) insertions.push([key, lines.slice()]);
    return { lo, hi, patches, insertions, deletions: this.deletions.clipped(lo, hi + 1) };
  }

  /** Puts the keys delta.lo..delta.hi back as they were captured. */
  restoreDelta(delta: OverlayDelta): void {
    const { lo, hi } = delta;
    for (const key of this.patches.keys()) if (inKeys(key, lo, hi)) this.patches.delete(key);
    for (const key of this.insertions.keys()) if (inKeys(key, lo, hi)) this.insertions.delete(key);
    this.deletions.removeRange(lo, hi + 1);
    for (const [key, content] of delta.patches) this.patches.set(key, content);
    for (const [key, lines] of delta.insertions) this.insertions.set(key, lines.slice());
    for (const [start, end] of delta.deletions) this.deletions.addRange(start, end);
    this.changed();
  }
}

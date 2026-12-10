import { EditOverlay } from "./EditOverlay";

/** Called for each virtual line in order: an original line (`insertOffset`
 *  -1) or the `insertOffset`-th line inserted before `origLine`. */
export type LineVisitor = (origLine: number, insertOffset: number) => void;

/** The virtual lines [from, to) of a stretch of `count` lines whose first
 *  is virtual line `virtual`; false once `to` is reached. */
function visitStretch(window: Walk, count: number, each: (k: number) => void): boolean {
  const { virtual, from, to } = window;
  if (virtual + count > from) {
    const first = Math.max(virtual, from);
    const last = Math.min(virtual + count, to);
    for (let line = first; line < last; line++) each(line - virtual);
    if (virtual + count >= to) return false;
  }
  window.virtual += count;
  return true;
}

interface Walk {
  from: number;
  to: number;
  /** The virtual number of the next line produced. */
  virtual: number;
}

/** One pass over the edits, in the order of the virtual lines. */
class VirtualWalk {
  private readonly keys: readonly number[];
  private orig = 0;
  private key = 0;
  private deleted = 0;

  constructor(
    private readonly overlay: EditOverlay,
    private readonly window: Walk,
    private readonly originalTotal: number,
    private readonly visit: LineVisitor,
  ) {
    this.keys = overlay.insertionKeys();
  }

  run(): void {
    const { keys } = this;
    const deletions = this.overlay.deletions;
    for (;;) {
      const nextKey = this.key < keys.length ? keys[this.key] : Infinity;
      const nextDeleted = this.deleted < deletions.rangeCount ? deletions.startAt(this.deleted) : Infinity;
      const stop = Math.min(nextKey, nextDeleted);
      if (!this.plain(stop) || stop === Infinity) return;
      if (nextKey === stop) {
        if (!this.inserted(stop)) return;
        this.key++;
      }
      if (nextDeleted === stop && !this.skipDeleted()) return;
    }
  }

  /** Untouched original lines map one to one. */
  private plain(stop: number): boolean {
    const end = Math.min(stop, this.originalTotal);
    const first = this.orig;
    if (end > first && !visitStretch(this.window, end - first, (k) => this.visit(first + k, -1))) return false;
    this.orig = Math.max(first, end);
    return true;
  }

  private inserted(at: number): boolean {
    return visitStretch(this.window, this.overlay.insertions.get(at)?.length ?? 0, (k) => this.visit(at, k));
  }

  /** A deleted range shows none of its lines, but the lines inserted
   *  before the lines inside it still show. */
  private skipDeleted(): boolean {
    const end = this.overlay.deletions.endAt(this.deleted);
    for (; this.key < this.keys.length && this.keys[this.key] < end; this.key++) {
      if (!this.inserted(this.keys[this.key])) return false;
    }
    this.orig = Math.max(this.orig, end);
    this.deleted++;
    return true;
  }
}

/** Visits the virtual lines [from, to) in one pass over the edits:
 *  O(insertion keys + deleted ranges), never O(file) nor O(deleted lines). */
export function walkVirtualLines(overlay: EditOverlay, range: { from: number; to: number; originalTotal: number }, visit: LineVisitor): void {
  if (!(range.to > range.from) || range.to <= 0) return;
  const window: Walk = { from: Math.max(0, range.from), to: range.to, virtual: 0 };
  new VirtualWalk(overlay, window, range.originalTotal, visit).run();
}

import { sanitizeStep } from "./sanitize-step";

/** Where to start reading for a line: a known line start, and how many
 *  line feeds to skip from there. */
export interface LineAnchor {
  offset: number;
  skipLines: number;
}

/** A known (line, offset) pair: closer to a target than any anchor when a
 *  caller resolves many nearby lines in turn. */
export interface LineHint {
  line: number;
  offset: number;
}

/** Anchors sit in shared memory: a search hands its workers a view of
 *  them, never a copy, whatever the size of the file. */
export function newAnchors(length: number): Float64Array {
  return new Float64Array(new SharedArrayBuffer(length * Float64Array.BYTES_PER_ELEMENT));
}

export function anchorsOf(values: readonly number[]): Float64Array {
  const anchors = newAnchors(values.length);
  anchors.set(values);
  return anchors;
}

/** A complete scan of the file. */
export interface IndexScan {
  anchorLines: Float64Array;
  anchorOffsets: Float64Array;
  newlineCount: number;
  size: number;
  endsWithNewline: boolean;
}

/** One (line, offset) anchor about every `step` lines keeps memory at
 *  O(lines / step); a line between two anchors costs a scan of about
 *  `step` lines. Anchors need not sit on multiples of `step`: workers emit
 *  them per byte range, and a save moves, renumbers or drops them. Both
 *  arrays are parallel, strictly increasing and start with (0, 0); each
 *  offset is the first byte of its line. */
export class SparseLineIndex {
  anchorLines = anchorsOf([0]);
  anchorOffsets = anchorsOf([0]);
  totalLines = 0;
  totalBytes = 0;
  eofOffset = 0;
  hasTrailingLine = false;
  /** Bumped on every rebuild or patch: data derived from the anchors, such
   *  as read hints, is stale from then on. */
  generation = 0;
  readonly step: number;

  constructor(step: number) {
    this.step = sanitizeStep(step);
  }

  reset(): void {
    this.install({ anchorLines: anchorsOf([0]), anchorOffsets: anchorsOf([0]), newlineCount: 0, size: 0, endsWithNewline: false });
  }

  install(scan: IndexScan): void {
    this.anchorLines = scan.anchorLines;
    this.anchorOffsets = scan.anchorOffsets;
    this.totalBytes = scan.size;
    this.eofOffset = scan.size;
    this.hasTrailingLine = scan.size > 0 && !scan.endsWithNewline;
    this.totalLines = scan.newlineCount + (this.hasTrailingLine ? 1 : 0);
    this.generation++;
  }

  /** The last anchor whose line is at or before `line`. */
  anchorIndexForLine(line: number): number {
    return lastAtOrBefore(this.anchorLines, line);
  }

  /** The last anchor whose offset is at or before `offset`. */
  anchorIndexForOffset(offset: number): number {
    return lastAtOrBefore(this.anchorOffsets, offset);
  }

  /** Where to scan from for `line`; `hint` serves when it is closer. */
  anchorOf(line: number, hint?: LineHint): LineAnchor {
    if (line <= 0) return { offset: 0, skipLines: 0 };
    if (line >= this.totalLines) return { offset: this.eofOffset, skipLines: 0 };
    const anchor = this.anchorIndexForLine(line);
    const anchorLine = this.anchorLines[anchor];
    if (hint && hint.line <= line && hint.line > anchorLine) {
      return { offset: hint.offset, skipLines: line - hint.line };
    }
    return { offset: this.anchorOffsets[anchor], skipLines: line - anchorLine };
  }
}

function lastAtOrBefore(sorted: Float64Array, value: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >>> 1;
    if (sorted[middle] <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

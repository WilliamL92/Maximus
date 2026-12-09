export interface LineAnchor {
  offset: number;
  skipLines: number;
}

/** One byte offset per `step` lines keeps memory at O(lines / step) for any
 *  file size; a line between two anchors costs a scan of at most `step`
 *  lines. offsets[k] is where line k × step starts. */
export class SparseLineIndex {
  readonly offsets: number[] = [0];
  totalLines = 0;
  totalBytes = 0;
  eofOffset = 0;
  hasTrailingLine = false;

  constructor(readonly step: number) {}

  reset(): void {
    this.offsets.length = 1;
    this.offsets[0] = 0;
    this.totalLines = 0;
    this.totalBytes = 0;
    this.eofOffset = 0;
    this.hasTrailingLine = false;
  }

  /** The offset to scan from for `line`, and how many line feeds to skip. */
  anchorOf(line: number): LineAnchor {
    if (line <= 0) return { offset: 0, skipLines: 0 };
    if (line >= this.totalLines) return { offset: this.eofOffset, skipLines: 0 };
    const anchor = Math.floor(line / this.step);
    return { offset: this.offsets[anchor], skipLines: line - anchor * this.step };
  }
}

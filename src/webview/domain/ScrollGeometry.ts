const maxSpacerPx = 30_000_000;

/** Maps the file's virtual height onto the scrollbar. Browsers cap an element
 *  near 33.5 M px, so past `maxSpacerPx` the spacer is compressed and one
 *  pixel of scrollTop spans several lines. */
export class ScrollGeometry {
  lineHeight = 18;
  scale = 1;
  private virtualHeight = 0;
  private spacerHeight = 0;

  /** Returns the spacer height for a file of `totalLines`. */
  resize(totalLines: number): number {
    this.virtualHeight = totalLines * this.lineHeight;
    this.spacerHeight = Math.min(this.virtualHeight, maxSpacerPx);
    this.scale = this.virtualHeight > 0 ? this.spacerHeight / this.virtualHeight : 1;
    return this.spacerHeight;
  }

  /** Where the scroll range ends: no drawn row may reach past it. */
  get spacerPx(): number {
    return this.spacerHeight;
  }

  /** How near the real bottom counts as the bottom: one virtual line, so a
   *  fast compressed scroll that stops a few pixels short still ends there. */
  endSnapPx(): number {
    if (this.scale >= 1) return 1;
    return Math.max(2, Math.ceil(this.lineHeight * this.scale));
  }

  virtualTop(scrollTop: number, clientHeight: number): number {
    if (this.scale >= 1) return scrollTop;
    const maxScroll = Math.max(0, this.spacerHeight - clientHeight);
    if (maxScroll === 0) return 0;
    const maxVirtual = Math.max(0, this.virtualHeight - clientHeight);
    if (scrollTop >= maxScroll - this.endSnapPx()) return maxVirtual;
    return (scrollTop / maxScroll) * maxVirtual;
  }

  realTop(virtualTop: number, clientHeight: number): number {
    if (this.scale >= 1) return virtualTop;
    const maxVirtual = Math.max(1, this.virtualHeight - clientHeight);
    const maxScroll = Math.max(0, this.spacerHeight - clientHeight);
    return (virtualTop / maxVirtual) * maxScroll;
  }
}

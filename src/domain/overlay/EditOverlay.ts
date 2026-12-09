/** A frozen copy of the overlay, for undo and for backups. */
export interface OverlaySnapshot {
  patches: Array<[number, string]>;
  insertions: Array<[number, string[]]>;
  deletions: number[];
}

/** The unsaved edits of a document, keyed by original line number: memory
 *  grows with the edited lines, never with the file. Inserted lines sit
 *  just before the original line they are keyed by, even a deleted one. */
export class EditOverlay {
  private readonly patches = new Map<number, string>();
  private readonly insertions = new Map<number, string[]>();
  private readonly deletions = new Set<number>();
  private interesting: number[] | null = null;

  isDirty(): boolean {
    return this.patches.size > 0 || this.insertions.size > 0 || this.deletions.size > 0;
  }

  hasOnlyPatches(): boolean {
    return this.patches.size > 0 && this.insertions.size === 0 && this.deletions.size === 0;
  }

  patchOf(line: number): string | undefined {
    return this.patches.get(line);
  }

  isDeleted(line: number): boolean {
    return this.deletions.has(line);
  }

  insertedBefore(line: number): readonly string[] | undefined {
    return this.insertions.get(line);
  }

  setLine(line: number, content: string): void {
    this.deletions.delete(line);
    this.patches.set(line, content);
    this.changed();
  }

  deleteLine(line: number): void {
    this.patches.delete(line);
    this.deletions.add(line);
    this.changed();
  }

  /** Rewrites an inserted line; false when there is none at that place. */
  setInserted(line: number, offset: number, content: string): boolean {
    const inserted = this.insertions.get(line);
    if (!inserted || offset >= inserted.length) return false;
    inserted[offset] = content;
    return true;
  }

  /** Inserts `lines` before original line `line`, after the first
   *  `offset` lines already inserted there. Array spreads, not call
   *  arguments: a paste of a million lines must not overflow the stack. */
  insertAt(line: number, offset: number, lines: string[]): void {
    const inserted = this.insertions.get(line) ?? [];
    this.insertions.set(line, [...inserted.slice(0, offset), ...lines, ...inserted.slice(offset)]);
    this.changed();
  }

  /** Drops inserted lines before `line` at the given offsets. */
  removeInserted(line: number, offsets: number[]): void {
    const inserted = this.insertions.get(line);
    if (!inserted) return;
    for (const offset of [...offsets].sort((a, b) => b - a)) {
      if (offset >= 0 && offset < inserted.length) inserted.splice(offset, 1);
    }
    if (inserted.length === 0) this.insertions.delete(line);
    this.changed();
  }

  /** The overlay applied to original lines read from line `start` on. */
  applyToRange(start: number, lines: string[]): string[] {
    const out: string[] = [];
    lines.forEach((raw, i) => {
      const line = start + i;
      for (const inserted of this.insertions.get(line) ?? []) out.push(inserted);
      if (!this.deletions.has(line)) out.push(this.patches.get(line) ?? raw);
    });
    return out;
  }

  /** Lines inserted at or past original line `line`, in order: those after
   *  the end of the file when `line` is the line count. */
  insertionsFrom(line: number): string[] {
    const keys = [...this.insertions.keys()].filter((key) => key >= line).sort((a, b) => a - b);
    return keys.flatMap((key) => this.insertions.get(key) ?? []);
  }

  virtualLineCount(originalTotal: number): number {
    let count = originalTotal - this.deletions.size;
    for (const inserted of this.insertions.values()) count += inserted.length;
    return count;
  }

  /** Original lines with insertions or a deletion, sorted: the only places
   *  where virtual and original numbering part ways. */
  interestingLines(): readonly number[] {
    this.interesting ??= [...new Set([...this.insertions.keys(), ...this.deletions])].sort((a, b) => a - b);
    return this.interesting;
  }

  reset(): void {
    this.patches.clear();
    this.insertions.clear();
    this.deletions.clear();
    this.changed();
  }

  snapshot(): OverlaySnapshot {
    return {
      patches: [...this.patches.entries()],
      insertions: [...this.insertions.entries()].map(([line, lines]): [number, string[]] => [line, [...lines]]),
      deletions: [...this.deletions],
    };
  }

  restore(snapshot: OverlaySnapshot): void {
    this.reset();
    for (const [line, content] of snapshot.patches) this.patches.set(line, content);
    for (const [line, lines] of snapshot.insertions) this.insertions.set(line, [...lines]);
    for (const line of snapshot.deletions) this.deletions.add(line);
  }

  private changed(): void {
    this.interesting = null;
  }
}

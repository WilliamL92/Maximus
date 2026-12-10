/** Closed while the file is swapped on disk, from just before the rename
 *  until the index matches the new file: reads and searches wait, since
 *  Windows refuses to rename a file that is still open. */
export class FileGate {
  private pending: Promise<void> | null = null;
  private opener: (() => void) | null = null;

  get closed(): boolean {
    return this.pending !== null;
  }

  close(): void {
    if (this.pending) return;
    this.pending = new Promise<void>((resolve) => (this.opener = resolve));
  }

  open(): void {
    const opener = this.opener;
    this.pending = null;
    this.opener = null;
    opener?.();
  }

  /** Settles once the gate is open. */
  async passed(): Promise<void> {
    while (this.pending) await this.pending;
  }
}

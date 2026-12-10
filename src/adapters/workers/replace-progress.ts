const progressEveryBytes = 1 << 22;

/** The replacements made so far, and a progress message every 4 MB read. */
export class ReplaceProgress {
  replacements = 0;
  private sinceReport = 0;

  constructor(private readonly report: (bytesProcessed: number, replacements: number) => void) {}

  read(bytes: number, position: number): void {
    this.sinceReport += bytes;
    if (this.sinceReport < progressEveryBytes) return;
    this.sinceReport = 0;
    this.report(position, this.replacements);
  }
}

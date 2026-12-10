/** Bytes an index worker reads at a time. */
export const chunkBytes = 1 << 22;

const progressEveryBytes = 1 << 22;

export interface ScanRange {
  startByte: number;
  endByte: number;
  startLine: number;
}

/** A progress message every 4 MB read: the main thread throttles further. */
export class SearchProgress {
  private sinceReport = 0;

  constructor(private readonly report: (bytesProcessed: number) => void) {}

  read(bytes: number, bytesProcessed: number): void {
    this.sinceReport += bytes;
    if (this.sinceReport < progressEveryBytes) return;
    this.sinceReport = 0;
    this.report(bytesProcessed);
  }
}

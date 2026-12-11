import { StopSignal } from "./stop-signal";

/** Bytes an index worker reads at a time. */
export const chunkBytes = 1 << 22;

const progressEveryBytes = 1 << 22;

export interface ScanRange {
  startByte: number;
  endByte: number;
  startLine: number;
}

/** Called after every read: honours the run's stop request, and sends a
 *  progress message every 4 MB (the main thread throttles further). */
export class SearchProgress {
  private sinceReport = 0;

  constructor(
    private readonly report: (bytesProcessed: number) => void,
    private readonly stop: StopSignal,
  ) {}

  read(bytes: number, bytesProcessed: number): void {
    this.stop.check();
    this.sinceReport += bytes;
    if (this.sinceReport < progressEveryBytes) return;
    this.sinceReport = 0;
    this.report(bytesProcessed);
  }
}

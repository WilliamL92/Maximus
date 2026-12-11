import { StopSignal } from "./stop-signal";

const progressEveryBytes = 1 << 22;

/** The replacements made so far; called after every read, it honours the
 *  run's stop request and sends a progress message every 4 MB. */
export class ReplaceProgress {
  replacements = 0;
  private sinceReport = 0;

  constructor(
    private readonly report: (bytesProcessed: number, replacements: number) => void,
    private readonly stop: StopSignal,
  ) {}

  read(bytes: number, position: number): void {
    this.stop.check();
    this.sinceReport += bytes;
    if (this.sinceReport < progressEveryBytes) return;
    this.sinceReport = 0;
    this.report(position, this.replacements);
  }
}

/** Lets a progress report through only when it reaches a new per mille (or
 *  a new `detail`, such as a count), and always at completion: a few
 *  thousand messages at most for any file size. */
export class PermilleGate {
  private lastPermille = -1;
  private lastDetail: number | undefined;

  pass(done: number, total: number, detail?: number): boolean {
    const permille = total > 0 ? Math.floor((done / total) * 1000) : 0;
    if (permille === this.lastPermille && detail === this.lastDetail && done < total) return false;
    this.lastPermille = permille;
    this.lastDetail = detail;
    return true;
  }
}

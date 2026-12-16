/** Lets a progress report through only when it reaches a new per mille,
 *  and always at completion: a bar moves at each 0.1 %, a thousand
 *  messages at most for any file size. */
export class PermilleGate {
  private lastPermille = -1;

  pass(done: number, total: number): boolean {
    const permille = total > 0 ? Math.floor((done / total) * 1000) : 0;
    if (permille === this.lastPermille && done < total) return false;
    this.lastPermille = permille;
    return true;
  }
}

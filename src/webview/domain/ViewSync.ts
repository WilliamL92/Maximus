/** Which host answers still describe the screen: the webview shows its
 *  edits before the host applies them. */
export class ViewSync {
  /** Moves on whenever line numbers may have changed. */
  epoch = 0;
  /** The `editRange` editing waits for, its end lines not loaded; 0: none. */
  rangeReplyWanted = 0;
  editsSent = 0;
  /** Sent with every edit: the host applies only edits of its revision. */
  rev = 0;
  /** line → first request id allowed to overwrite it after an edit here. */
  private readonly guards = new Map<number, number>();

  renumber(): void {
    this.epoch++;
    this.guards.clear();
  }

  guard(line: number, firstAllowedId: number): void {
    this.guards.set(line, firstAllowedId);
  }

  allows(line: number, requestId: number): boolean {
    const guard = this.guards.get(line);
    return guard === undefined || requestId >= guard;
  }

  adopt(rev: unknown): void {
    if (Number.isInteger(rev)) this.rev = rev as number;
  }

  /** The host had handled every edit sent: its line count and caret hold. */
  sawAll(seen: unknown): boolean {
    return Number.isInteger(seen) && seen === this.editsSent;
  }

  restart(rev: unknown, seen: unknown): void {
    this.rev = Number.isInteger(rev) ? (rev as number) : 0;
    this.editsSent = Number.isInteger(seen) ? (seen as number) : 0;
    this.rangeReplyWanted = 0;
  }
}

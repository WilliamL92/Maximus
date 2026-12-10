/** VS Code shows the tab modified from its place in the undo stack against
 *  the place at the last save, which lies after save, undo, type, or when
 *  an undo races a save. This replays that bookkeeping to tell it the truth. */
export class SavedState {
  /** Opened from a hot exit backup: modified until saved or reverted. */
  fromBackup = false;
  saveCalls = 0;
  /** Edits announced to VS Code; `confirmed`: how many it surely processed. */
  announced = 0;
  private confirmed = 0;
  private stackSize = 0;
  private stackPos = -1;
  /** Places VS Code may hold as saved: several when an undo raced a save. */
  private savedPos = new Set<number>([-1]);
  private flagged = false;
  private unsure = false;
  /** Places seen while VS Code acknowledges a save. */
  private settling: Set<number> | null = null;

  /** VS Code drops what could still be redone and appends the edit. */
  edited(): void {
    this.stackPos++;
    this.stackSize = this.stackPos + 1;
    this.announced++;
  }

  moved(delta: number): void {
    this.stackPos += delta;
    this.settling?.add(this.stackPos);
  }

  confirmedUpTo(count: number): void {
    if (count > this.confirmed) this.confirmed = count;
  }

  /** Edits are pending that VS Code may not show: it is told outright,
   *  which keeps the tab modified until the next save or revert. */
  needsFlag(dirty: boolean): boolean {
    if (!dirty || this.shownModified()) return false;
    this.flagged = true;
    return true;
  }

  saveResolved(): void {
    this.flagged = false;
    this.fromBackup = false;
    this.settling = new Set<number>([this.stackPos]);
  }

  /** `reached` false: VS Code may not have processed the answer to `call`. */
  saveSettled(call: number, reached: boolean): void {
    const seen = this.settling;
    this.settling = null;
    if (!seen) return;
    if (!reached) this.unsure = true;
    if (reached && call === this.saveCalls) {
      this.savedPos = seen;
      this.unsure = false;
      return;
    }
    // A newer save superseded this one: VS Code may have ignored it.
    for (const place of seen) this.savedPos.add(place);
  }

  /** VS Code went back to its saved place and forgot what came after. */
  reverted(): void {
    this.flagged = false;
    this.fromBackup = false;
    // An edit announced just before may land on the stack it just rewound.
    if (this.savedPos.size !== 1 || this.confirmed !== this.announced) this.unsure = true;
    const place = Math.max(-1, ...this.savedPos);
    this.stackPos = place;
    this.stackSize = place + 1;
  }

  private shownModified(): boolean {
    if (this.flagged) return true;
    if (this.unsure) return false;
    return this.stackSize > 0 ? !this.savedPos.has(this.stackPos) : this.fromBackup;
  }
}

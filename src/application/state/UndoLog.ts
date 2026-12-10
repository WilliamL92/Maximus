/** One applied edit; both run in the document's queue and never reject. */
export interface HistoryStep {
  undo(): Promise<void>;
  redo(): Promise<void>;
}

/** VS Code holds one opaque entry per edit and can be a step behind (an
 *  undo typed right after a key reaches the host after it), so the order
 *  is kept here: undo takes back the last edit, redo the last undone. */
export class UndoLog {
  private done: HistoryStep[] = [];
  private undone: HistoryStep[] = [];
  /** Where a revert goes back to. */
  private doneAtSave: HistoryStep[] = [];

  push(step: HistoryStep): void {
    this.done.push(step);
    this.undone.length = 0;
  }

  /** None when VS Code holds an entry the host has no step for. */
  async travel(forward: boolean): Promise<void> {
    const step = (forward ? this.undone : this.done).pop();
    if (!step) return;
    (forward ? this.done : this.undone).push(step);
    await (forward ? step.redo() : step.undo());
  }

  /** The steps can no longer be relied on. */
  forget(): void {
    this.done = [];
    this.undone = [];
    this.doneAtSave = [];
  }

  saved(): void {
    this.doneAtSave = this.done.slice();
  }

  reverted(): void {
    this.done = this.doneAtSave.slice();
    this.undone = [];
  }
}

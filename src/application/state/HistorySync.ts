import { EditHistory } from "../ports/HostServices";
import { SavedState } from "./SavedState";
import { TaskQueue } from "./TaskQueue";
import { HistoryStep, UndoLog } from "./UndoLog";

const confirmDelayMs = 50;
const replyTimeoutMs = 2000;

/** Keeps the host's undo order and VS Code's modified mark in step. */
export class HistorySync {
  readonly saved = new SavedState();
  private readonly log = new UndoLog();
  private confirmTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;

  constructor(
    private readonly editor: EditHistory,
    private readonly queue: TaskQueue,
    private readonly isDirty: () => boolean,
  ) {}

  /** Registers an edit just applied, and tells VS Code. */
  record(step: HistoryStep, label: string): void {
    this.log.push(step);
    this.saved.edited();
    this.confirmEdits();
    this.editor.record(
      () => {
        this.saved.moved(-1);
        return this.queue.runEdit(() => this.travel(false));
      },
      () => {
        this.saved.moved(1);
        return this.queue.runEdit(() => this.travel(true));
      },
      label,
    );
  }

  /** Makes sure VS Code shows the document modified while edits are
   *  pending; nothing to do in the usual case. */
  flagModified(): void {
    if (!this.disposed && this.saved.needsFlag(this.isDirty())) this.editor.changed();
  }

  forget(): void {
    this.log.forget();
  }

  /** In the queue, once the document shows the saved file again. */
  reverted(): void {
    this.log.reverted();
  }

  /** Queues a save and what must follow it. VS Code takes its place in the
   *  undo stack when it receives the answer as the saved state: whatever is
   *  queued behind the save must reach it after that, or count as saved. */
  queueSave(write: () => Promise<void>): Promise<void> {
    const call = ++this.saved.saveCalls;
    let succeeded = false;
    const result = this.queue.run(async () => {
      await write();
      succeeded = true;
      this.saved.saveResolved();
      this.log.saved();
    });
    void this.queue.run(async () => {
      if (!succeeded) return;
      this.saved.saveSettled(call, await this.afterReply());
      this.flagModified();
    });
    return result;
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.confirmTimer);
  }

  private async travel(forward: boolean): Promise<void> {
    await this.log.travel(forward);
    // VS Code moved in its stack either way, maybe onto its saved place.
    this.flagModified();
  }

  /** Settles once VS Code processed everything sent so far; false when
   *  that could not be made sure of in time. */
  private afterReply(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      // The pending answer leaves first, then one round trip.
      setImmediate(() => {
        const timer = setTimeout(() => resolve(false), replyTimeoutMs);
        const done = (): void => {
          clearTimeout(timer);
          resolve(true);
        };
        this.editor.roundTrip().then(done, done);
      });
    });
  }

  /** Shortly after the last edit, one round trip to VS Code: once it is
   *  back, every edit announced before it left was processed there. A
   *  revert tells nothing of what VS Code had received; this does. */
  private confirmEdits(): void {
    if (this.confirmTimer) {
      this.confirmTimer.refresh();
      return;
    }
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = undefined;
      if (this.disposed) return;
      const upTo = this.saved.announced;
      const done = (): void => this.saved.confirmedUpTo(upTo);
      this.editor.roundTrip().then(done, done);
    }, confirmDelayMs);
    this.confirmTimer.unref?.();
  }
}

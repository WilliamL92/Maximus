import { describe, EditorContext } from "./EditorContext";
import { EditReplies } from "./EditReplies";

/** What an undo or redo did: false when it no longer applies (nothing was
 *  changed), else how to tell the webview. */
export type StepOutcome = false | (() => void);

type Step = () => Promise<StepOutcome> | StepOutcome;

/** Registers an edit just applied: its undo and redo run in the queue. */
export class UndoRecorder {
  constructor(
    private readonly context: EditorContext,
    private readonly replies: EditReplies,
  ) {}

  record(label: string, undo: Step, redo: Step): void {
    this.context.history.record({ undo: this.guarded(undo), redo: this.guarded(redo) }, label);
  }

  private guarded(apply: Step): () => Promise<void> {
    return async () => {
      const { session, history } = this.context;
      if (session.disposed) return;
      try {
        await this.tell(apply);
      } catch (error) {
        // Whatever state the step left, the older steps were recorded
        // against another one: they are all dropped.
        history.forget();
        session.rev++;
        session.post({ type: "error", message: this.context.translator.t("Undo failed: {0}", describe(this.context, error)) });
        this.replies.resync();
      }
      session.post({ type: "dirty", dirty: session.overlay.isDirty() });
      history.flagModified();
    };
  }

  private async tell(apply: Step): Promise<void> {
    const { session, translator } = this.context;
    const outcome = await apply();
    if (outcome) {
      // The webview did not make this change: what it sent meanwhile was
      // computed without it.
      session.rev++;
      outcome();
      return;
    }
    const message = translator.t("This change can no longer be undone or redone: the file was saved or reloaded since.");
    session.post({ type: "error", message });
    this.replies.resync();
  }
}

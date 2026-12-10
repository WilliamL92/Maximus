import { EditorContext } from "./EditorContext";

/** The webview shows its edits before the host applies them: an edit not
 *  applied makes it reload the real state. */
export class EditReplies {
  constructor(private readonly context: EditorContext) {}

  /** First thing done in the queue with a webview edit. */
  admit(rev: unknown, requestId: number | undefined, valid: boolean): boolean {
    const { session, translator } = this.context;
    session.editsSeen++;
    if (session.disposed) return false;
    if (rev !== session.rev) {
      // Computed before the webview learned of a change made here: it
      // describes lines that changed or moved since. The view reloads.
      this.resync(requestId);
      return false;
    }
    if (valid) return true;
    this.refuse(requestId, translator.t("This edit could not be applied (invalid or too large)."));
    return false;
  }

  /** The webview may have sent other edits on top of this one: the
   *  revision moves on, so none of them applies either. */
  refuse(requestId: number | undefined, message?: string): void {
    const { session } = this.context;
    if (session.disposed) return;
    session.rev++;
    if (message !== undefined) session.post({ type: "error", message });
    this.resync(requestId);
  }

  /** Each `editRange` (`requestId`) gets exactly one answer. */
  resync(requestId?: number, caret?: { line: number; col: number }): void {
    const { session } = this.context;
    session.post({
      type: "editRangeApplied",
      requestId,
      undone: true,
      totalLines: session.virtualTotal(),
      caretLine: caret?.line,
      caretCol: caret?.col,
      rev: session.rev,
      seen: session.editsSeen,
    });
    session.post({ type: "dirty", dirty: session.overlay.isDirty() });
  }
}

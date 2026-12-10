import { PartialLineError, StaleRangeError } from "../../domain/errors/MaximusError";
import { RangeEditResult, replaceVirtualRange, VirtualRange } from "../../domain/overlay/replace-range";
import { readVirtualLine } from "../../domain/overlay/virtual-lines";
import { describe, EditorContext } from "./EditorContext";
import { EditLine, EditTools } from "./EditLine";

/** A range edit as the webview sends it; `expectFrom` and `expectTo` are
 *  what it had on the first and last lines, when it had them. */
export interface RangeEditRequest {
  range: VirtualRange;
  replacement: string;
  expectFrom?: string;
  expectTo?: string;
}

/** Replaces a virtual range with text that may hold line feeds: Enter,
 *  joins, deletions across lines, pastes. Always answers with one
 *  `editRangeApplied` carrying the request's id. */
export class EditRange {
  constructor(
    private readonly context: EditorContext,
    private readonly tools: EditTools,
    private readonly editLine: EditLine,
  ) {}

  execute(edit: RangeEditRequest | null, rev: unknown, requestId: number | undefined): Promise<void> {
    return this.context.session.queue.runEdit(async () => {
      if (!this.tools.replies.admit(rev, requestId, edit !== null) || !edit) return;
      await this.apply(edit, requestId);
    });
  }

  private async apply(edit: RangeEditRequest, requestId: number | undefined): Promise<void> {
    const { session, translator } = this.context;
    if (edit.range.toLine >= session.virtualTotal()) {
      // Past the end: the webview had not caught up with a shorter file.
      this.tools.replies.refuse(requestId);
      return;
    }
    if (await this.asLineEdit(edit, requestId)) return;
    let result: RangeEditResult;
    try {
      const original = { total: session.originalTotal(), read: (line: number) => this.tools.lines.strict(line) };
      const expect = { from: edit.expectFrom, to: edit.expectTo };
      result = await replaceVirtualRange(session.overlay, original, { range: edit.range, replacement: edit.replacement, expect });
    } catch (error) {
      // Nothing was changed.
      const message = error instanceof StaleRangeError ? undefined : translator.t("Edit failed: {0}", describe(this.context, error));
      this.tools.replies.refuse(requestId, message);
      return;
    }
    this.record(edit.range.fromLine, result);
    const { caretLine, caretCol } = result;
    const fromLine = edit.range.fromLine;
    session.post({ type: "editRangeApplied", requestId, undone: false, totalLines: session.virtualTotal(), caretLine, caretCol, fromLine, rev: session.rev, seen: session.editsSeen });
    session.post({ type: "dirty", dirty: true });
    this.context.history.flagModified();
  }

  /** One line, no line feed: the line count stays, so it is a plain line
   *  edit, whose undo survives a save. False for a line too long to be
   *  loaded: only the general case can check it and replace it whole. */
  private async asLineEdit(edit: RangeEditRequest, requestId: number | undefined): Promise<boolean> {
    const { session, translator } = this.context;
    const { fromLine, fromCol, toLine, toCol } = edit.range;
    if (fromLine !== toLine || edit.replacement.includes("\n")) return false;
    let text: string;
    try {
      text = await readVirtualLine(session.overlay, fromLine, { total: session.originalTotal(), read: (line) => this.tools.lines.strict(line) });
    } catch (error) {
      if (error instanceof PartialLineError) return false;
      this.tools.replies.refuse(requestId, translator.t("Edit failed: {0}", describe(this.context, error)));
      return true;
    }
    if (edit.expectFrom !== undefined && edit.expectFrom !== text) {
      this.tools.replies.refuse(requestId);
      return true;
    }
    const before = text.slice(0, Math.min(fromCol, text.length));
    const after = text.slice(Math.min(toCol, text.length));
    const rangeReply = { requestId, caretCol: before.length + edit.replacement.length };
    await this.editLine.apply({ line: fromLine, content: before + edit.replacement + after, rangeReply, current: text });
    return true;
  }

  /** Undo and redo restore the touched part of the overlay, in O(size of
   *  the edit), and only while that overlay is not saved. */
  private record(fromLine: number, result: RangeEditResult): void {
    const { session, translator } = this.context;
    const overlayEpoch = session.overlayEpoch;
    this.tools.undo.record(
      translator.t("Edit range"),
      () => {
        if (session.overlayEpoch !== overlayEpoch) return false;
        session.overlay.restoreDelta(result.before);
        // Back to where the edit started.
        return () => this.tools.replies.resync(undefined, { line: fromLine, col: result.startCol });
      },
      () => {
        if (session.overlayEpoch !== overlayEpoch) return false;
        session.overlay.restoreDelta(result.after);
        // Not an answer to the webview: it has to reload.
        const { caretLine, caretCol } = result;
        return () =>
          session.post({ type: "editRangeApplied", undone: false, resync: true, totalLines: session.virtualTotal(), caretLine, caretCol, rev: session.rev, seen: session.editsSeen });
      },
    );
  }
}

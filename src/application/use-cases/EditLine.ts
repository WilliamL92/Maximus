import { LinePosition, virtualToOrig } from "../../domain/overlay/virtual-lines";
import { describe, EditorContext } from "./EditorContext";
import { EditReplies } from "./EditReplies";
import { OriginalLines } from "./OriginalLines";
import { StepOutcome, UndoRecorder } from "./UndoRecorder";

/** A whole line as the webview sends it on a key; `prev` is what it had. */
export interface LineEditRequest {
  line: number;
  content: string;
  prev?: string;
}

/** A line edit, or a one line `editRange` that leaves the line count alone. */
export interface LineChange {
  line: number;
  content: string;
  /** What the webview had on the line, when it said. */
  expected?: string;
  /** Set when it came as an `editRange`: it is answered as one. */
  rangeReply?: { requestId: number | undefined; caretCol: number };
  /** The line's text, just read by the caller. */
  current?: string;
}

export interface EditTools {
  replies: EditReplies;
  undo: UndoRecorder;
  lines: OriginalLines;
}

/** Rewrites one virtual line, as an undoable edit. */
export class EditLine {
  constructor(
    private readonly context: EditorContext,
    private readonly tools: EditTools,
  ) {}

  /** Queued behind every earlier edit; `edit` is null when malformed. */
  execute(edit: LineEditRequest | null, rev: unknown): Promise<void> {
    return this.context.session.queue.runEdit(async () => {
      if (!this.tools.replies.admit(rev, undefined, edit !== null) || !edit) return;
      await this.apply({ line: edit.line, content: edit.content, expected: edit.prev });
    });
  }

  /** Runs in the queue. */
  async apply(change: LineChange): Promise<void> {
    const { session } = this.context;
    const total = session.originalTotal();
    const position = virtualToOrig(session.overlay, change.line, total);
    if (!position) {
      // The webview edited a line that does not exist.
      this.tools.replies.refuse(change.rangeReply?.requestId);
      return;
    }
    const applied = position.insertOffset === -1 ? await this.editOriginal(position.origLine, change) : this.editInserted(position, change);
    if (!applied) return;
    if (change.rangeReply) {
      const { requestId, caretCol } = change.rangeReply;
      const { line } = change;
      const totalLines = session.overlay.virtualLineCount(total);
      session.post({ type: "editRangeApplied", requestId, undone: false, totalLines, caretLine: line, caretCol, fromLine: line, rev: session.rev, seen: session.editsSeen });
    }
    session.post({ type: "dirty", dirty: true });
    this.context.history.flagModified();
  }

  /** Undo and redo name the line by its number in the file: they still
   *  apply after a save, as long as no line was added or removed and the
   *  line holds what the step left there. */
  private async editOriginal(origLine: number, change: LineChange): Promise<boolean> {
    const { session } = this.context;
    const requestId = change.rangeReply?.requestId;
    let previous: string;
    try {
      previous = session.overlay.patchOf(origLine) ?? change.current ?? (await this.tools.lines.strict(origLine));
    } catch (error) {
      // Too long to be edited here.
      this.tools.replies.refuse(requestId, describe(this.context, error));
      return false;
    }
    if (change.expected !== undefined && change.expected !== previous) {
      // Not the line the webview was showing.
      this.tools.replies.refuse(requestId);
      return false;
    }
    session.overlay.setLine(origLine, change.content);
    const epochs = { line: session.lineEpoch, overlay: session.overlayEpoch };
    const swap = async (from: string, to: string): Promise<StepOutcome> => {
      if (session.lineEpoch !== epochs.line || !(await this.tools.lines.swap(origLine, from, to))) return false;
      // Same overlay as when the edit was made: same line number.
      if (session.overlayEpoch === epochs.overlay) return () => this.invalidate(change.line);
      if (!session.overlay.hasStructure()) return () => this.invalidate(origLine);
      return () => this.tools.replies.resync();
    };
    this.tools.undo.record(this.label(change.line), () => swap(change.content, previous), () => swap(previous, change.content));
    return true;
  }

  /** An inserted line exists only in the overlay: once saved it is an
   *  ordinary line of the file, and the step no longer applies. */
  private editInserted({ origLine, insertOffset }: LinePosition, change: LineChange): boolean {
    const { overlay } = this.context.session;
    const previous = overlay.insertedLine(origLine, insertOffset);
    if (previous === undefined || (change.expected !== undefined && change.expected !== previous)) {
      this.tools.replies.refuse(change.rangeReply?.requestId);
      return false;
    }
    overlay.setInsertedLine(origLine, insertOffset, change.content);
    const overlayEpoch = this.context.session.overlayEpoch;
    const swap = (from: string, to: string): StepOutcome => {
      if (this.context.session.overlayEpoch !== overlayEpoch) return false;
      if (overlay.insertedLine(origLine, insertOffset) !== from) return false;
      overlay.setInsertedLine(origLine, insertOffset, to);
      return () => this.invalidate(change.line);
    };
    this.tools.undo.record(this.label(change.line), () => swap(change.content, previous), () => swap(previous, change.content));
    return true;
  }

  private invalidate(line: number): void {
    const { session } = this.context;
    session.post({ type: "invalidate", line, rev: session.rev, seen: session.editsSeen });
  }

  private label(line: number): string {
    return this.context.translator.t("Edit line {0}", line + 1);
  }
}

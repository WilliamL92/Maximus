import { replaceVirtualRange, VirtualRange } from "../../domain/overlay/replace-range";
import { EditHistory } from "../ports/HostServices";
import { describeError } from "./describe-error";
import { EditorContext } from "./EditorContext";

/** Replaces a virtual range with text that may hold line feeds: Enter,
 *  joins, deletions across lines, pastes. Undo restores a snapshot of the
 *  edits, which costs O(edited lines), never O(file). */
export class EditRange {
  constructor(
    private readonly context: EditorContext,
    private readonly history: EditHistory,
  ) {}

  async execute(range: VirtualRange, replacement: string, requestId: number): Promise<void> {
    const { session, translator } = this.context;
    const { overlay } = session;
    const total = session.originalTotal();
    const before = overlay.snapshot();
    try {
      const original = { total, read: (line: number) => session.readOriginalLine(line) };
      const caret = await replaceVirtualRange(overlay, original, range, replacement);
      const after = overlay.snapshot();
      const totalLines = () => overlay.virtualLineCount(total);
      this.history.record(
        () => {
          overlay.restore(before);
          session.post({ type: "editRangeApplied", requestId, undone: true, totalLines: totalLines() });
        },
        () => {
          overlay.restore(after);
          session.post({ type: "editRangeApplied", requestId, undone: false, totalLines: totalLines(), ...caret });
        },
        translator.t("Edit range"),
      );
      session.post({
        type: "editRangeApplied",
        requestId,
        undone: false,
        totalLines: totalLines(),
        ...caret,
        fromLine: range.fromLine,
      });
      session.post({ type: "dirty", dirty: true });
    } catch (error) {
      overlay.restore(before);
      session.post({ type: "error", message: translator.t("Edit failed: {0}", describeError(error, translator)) });
    }
  }
}

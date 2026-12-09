import { LinePosition, virtualToOrig } from "../../domain/overlay/virtual-lines";
import { EditHistory } from "../ports/HostServices";
import { EditorContext } from "./EditorContext";

interface LineEdit {
  line: number;
  content: string;
  label: string;
}

/** Rewrites one virtual line, as an undoable edit. */
export class EditLine {
  constructor(
    private readonly context: EditorContext,
    private readonly history: EditHistory,
  ) {}

  async execute(line: number, content: string): Promise<void> {
    const { session, translator } = this.context;
    const position = virtualToOrig(session.overlay, line, session.originalTotal());
    if (!position) return;
    const edit = { line, content, label: translator.t("Edit line {0}", line + 1) };
    if (position.insertOffset === -1) await this.editOriginal(position.origLine, edit);
    else this.editInserted(position, edit);
    session.post({ type: "dirty", dirty: true });
  }

  private async editOriginal(origLine: number, { line, content, label }: LineEdit): Promise<void> {
    const { session } = this.context;
    const { overlay } = session;
    const previous = await this.currentText(origLine);
    overlay.setLine(origLine, content);
    const invalidate = () => session.post({ type: "invalidate", line });
    this.history.record(
      () => {
        if (previous === null) overlay.deleteLine(origLine);
        else overlay.setLine(origLine, previous);
        invalidate();
      },
      () => {
        overlay.setLine(origLine, content);
        invalidate();
      },
      label,
    );
  }

  private editInserted({ origLine, insertOffset }: LinePosition, { line, content, label }: LineEdit): void {
    const { session } = this.context;
    const { overlay } = session;
    const previous = overlay.insertedBefore(origLine)?.[insertOffset];
    if (previous === undefined || !overlay.setInserted(origLine, insertOffset, content)) return;
    const invalidate = () => session.post({ type: "invalidate", line });
    this.history.record(
      () => {
        overlay.setInserted(origLine, insertOffset, previous);
        invalidate();
      },
      () => {
        overlay.setInserted(origLine, insertOffset, content);
        invalidate();
      },
      label,
    );
  }

  /** The line as shown now, edits applied, for undo; null when unreadable. */
  private async currentText(origLine: number): Promise<string | null> {
    const { reader, overlay } = this.context.session;
    if (!reader) return null;
    const raw = await reader.readLines(origLine, origLine + 1);
    if (raw.length === 0) return null;
    return overlay.patchOf(origLine) ?? raw[0];
  }
}

import { PartialLineError } from "../../domain/errors/MaximusError";
import { DocumentSession } from "../state/DocumentSession";

/** Original lines as the file holds them, for edits and their undo. */
export class OriginalLines {
  constructor(private readonly session: DocumentSession) {}

  /** Refuses a line shown cut: an edit built from it would destroy what is
   *  not shown. "" when there is no such line or no file. */
  async strict(origLine: number): Promise<string> {
    const reader = this.session.reader;
    if (!reader) return "";
    const result = await reader.readLine(origLine);
    if (!result) return "";
    if (result.truncated) throw new PartialLineError(result.text);
    return result.text;
  }

  /** Undo or redo of an edit of an original line: gives it `to`, provided
   *  it still holds `from`, what the step left there. When `to` is what the
   *  file holds, the line simply stops being edited. */
  async swap(origLine: number, from: string, to: string): Promise<boolean> {
    const { overlay } = this.session;
    if (overlay.isDeleted(origLine)) return false;
    const onDisk = await this.onDisk(origLine);
    const current = overlay.patchOf(origLine) ?? onDisk;
    if (current !== from) return false;
    if (onDisk === to) overlay.clearPatch(origLine);
    else overlay.setLine(origLine, to);
    return true;
  }

  /** Undefined when it cannot be told: no file, a line shown cut, no such
   *  line. */
  private async onDisk(origLine: number): Promise<string | undefined> {
    const reader = this.session.reader;
    if (!reader) return undefined;
    try {
      const result = await reader.readLine(origLine);
      return result && !result.truncated ? result.text : undefined;
    } catch {
      return undefined;
    }
  }
}

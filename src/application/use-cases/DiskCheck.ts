import { MaximusError } from "../../domain/errors/MaximusError";
import { FileProbe } from "../ports/FileProbe";
import { EditorContext } from "./EditorContext";
import { FileAccess } from "./FileAccess";

function changedOnDisk(): MaximusError {
  return new MaximusError(
    "changedOnDisk",
    'The file was changed on disk by another program since it was opened, so the pending edits cannot be applied safely. Run "File: Revert File" to reload it.',
  );
}

/** The pending edits name lines of the file as it was opened: before
 *  writing, the file must still be there in that shape. */
export class DiskCheck {
  constructor(
    private readonly context: EditorContext,
    private readonly probe: FileProbe,
    private readonly files: FileAccess,
  ) {}

  async beforeSave(): Promise<void> {
    const { session } = this.context;
    if (session.identityJob) await session.identityJob;
    const now = await this.probe.stat(session.filePath);
    const { index, overlay } = session;
    if (now.size < index.eofOffset) throw changedOnDisk();
    // Growing is fine, a log still being written; anything else is not.
    if (session.identity && !(await this.probe.stillDescribes(session.filePath, session.identity, now))) throw changedOnDisk();
    if (now.size <= index.eofOffset || !index.hasTrailingLine) return;
    // The file grew while its last line was unfinished: an edit of that
    // line, made on half of it, would drop what was added since.
    const last = index.totalLines - 1;
    if (overlay.patchOf(last) !== undefined || overlay.isDeleted(last)) throw changedOnDisk();
    // Otherwise the completed line is taken in.
    session.post({ type: "saveStage", stage: "reindex" });
    await this.files.reloadIndex();
  }
}

import { parseBackup } from "../../domain/overlay/backup-file";
import { FileProbe } from "../ports/FileProbe";
import { BackupStore, SaveCommand } from "../ports/HostServices";
import { describe, EditorContext } from "./EditorContext";
import { EditReplies } from "./EditReplies";
import { FileAccess } from "./FileAccess";

export interface KeepParts {
  backups: BackupStore;
  saveCommand: SaveCommand;
  probe: FileProbe;
  files: FileAccess;
  replies: EditReplies;
}

/** The ways a document's edits are kept or dropped besides the save
 *  itself: the hot exit backup, revert, and the Save button. */
export class KeepDocument {
  constructor(
    private readonly context: EditorContext,
    private readonly parts: KeepParts,
  ) {}

  /** Reopened from a hot exit backup: its edits apply once the index is
   *  ready, and only to the very file they were made on. */
  async loadBackup(backupId: string): Promise<void> {
    const { session, history } = this.context;
    history.saved.fromBackup = true;
    const raw = await this.parts.backups.read(backupId);
    session.pendingRestore = raw === undefined ? undefined : parseBackup(raw);
  }

  /** Writes the edits next to VS Code's backups, O(edits): deleted lines
   *  are kept as ranges. Returns how to delete them. */
  async backup(destination: string): Promise<() => Promise<void>> {
    const { session } = this.context;
    if (session.identityJob) await session.identityJob;
    const { identity } = session;
    const content = JSON.stringify({
      v: 2,
      size: identity ? identity.size : -1,
      mtimeMs: identity ? identity.mtimeMs : -1,
      digest: identity ? identity.digest : "",
      overlay: session.overlay.snapshot(),
    });
    await this.parts.backups.write(destination, content);
    return () => this.parts.backups.remove(destination);
  }

  /** VS Code already rewound its undo stack when it calls this. Reverting
   *  means showing what is on disk: a file that changed there since it was
   *  indexed is read again. */
  revert(): Promise<void> {
    const { session, history } = this.context;
    history.saved.reverted();
    return session.queue.run(async () => {
      if (session.bootstrap) await session.bootstrap;
      session.overlay.reset();
      session.overlayEpoch++;
      session.rev++;
      history.reverted();
      await this.reloadIfChanged();
      this.parts.replies.resync();
    });
  }

  /** The Save button runs the editor's own Save, which clears its dot. */
  async requestSave(): Promise<void> {
    const { session, translator } = this.context;
    try {
      await this.parts.saveCommand.run();
    } catch (error) {
      session.post({ type: "error", message: translator.t("Save failed: {0}", describe(this.context, error)) });
    }
  }

  private async reloadIfChanged(): Promise<void> {
    const { session } = this.context;
    try {
      if (session.identityJob) await session.identityJob;
      const now = await this.parts.probe.stat(session.filePath);
      const { identity } = session;
      if (!identity || now.size !== identity.size || now.mtimeMs !== identity.mtimeMs) await this.parts.files.reloadIndex();
    } catch {
      // The file cannot be reached: what is there stays.
    }
  }
}

import { BackupStore, SaveCommand } from "../ports/HostServices";
import { CopyWriter } from "../ports/DocumentWriters";
import { describeError } from "./describe-error";
import { EditorContext } from "./EditorContext";

export interface KeepPorts {
  copier: CopyWriter;
  backups: BackupStore;
  saveCommand: SaveCommand;
}

/** The ways a document's edits are kept or dropped besides the save
 *  itself: Save As, the hot-exit backup, revert, and the Save button. */
export class KeepDocument {
  constructor(
    private readonly context: EditorContext,
    private readonly ports: KeepPorts,
  ) {}

  saveAs(destination: string): Promise<void> {
    const { session } = this.context;
    return this.ports.copier.copyWithEdits(session.filePath, destination, session.overlay);
  }

  /** Writes the edits next to VS Code's backups; returns how to delete them. */
  async backup(destination: string): Promise<() => Promise<void>> {
    await this.ports.backups.write(destination, JSON.stringify(this.context.session.overlay.snapshot()));
    return () => this.ports.backups.remove(destination);
  }

  revert(): void {
    this.context.session.overlay.reset();
  }

  /** The Save button runs the editor's own Save, which clears its dot. */
  async requestSave(): Promise<void> {
    const { session, translator } = this.context;
    try {
      await this.ports.saveCommand.run();
    } catch (error) {
      session.post({ type: "error", message: translator.t("Save failed: {0}", describeError(error, translator)) });
    }
  }
}

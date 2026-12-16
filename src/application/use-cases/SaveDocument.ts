import { patchSparseIndex } from "../../domain/index/patch-sparse-index";
import { PermilleGate } from "../../domain/progress/PermilleGate";
import { ByteProgress, OverlayWriter, SaveOptions, SaveOutcome } from "../ports/DocumentWriters";
import { FileProbe } from "../ports/FileProbe";
import { SearchJob } from "../state/SearchJob";
import { DiskCheck } from "./DiskCheck";
import { describe, describeWrite, EditorContext } from "./EditorContext";
import { FileAccess } from "./FileAccess";

export interface SaveParts {
  writer: OverlayWriter;
  probe: FileProbe;
  files: FileAccess;
}

/** Writes the edits into the file, then brings the index up to date the
 *  cheapest way the save allows: keep it, patch it, or rebuild it. VS Code
 *  may ask several times in a row (Ctrl+S reaches the workbench and the
 *  webview): the calls line up, the later ones find nothing to save. */
export class SaveDocument {
  private readonly disk: DiskCheck;

  constructor(
    private readonly context: EditorContext,
    private readonly parts: SaveParts,
  ) {
    this.disk = new DiskCheck(context, parts.probe, parts.files);
  }

  execute(): Promise<void> {
    return this.context.history.queueSave(() => this.saveNow());
  }

  /** The same binary copy as a save, written to `destination`. VS Code then
   *  opens the copy in place of this document, which goes back to what its
   *  own file holds, as VS Code does for text files. */
  saveAs(destination: string): Promise<void> {
    const { session, settings } = this.context;
    return this.context.history.queueSave(async () => {
      if (session.bootstrap) await session.bootstrap;
      // Save As onto the file itself is a plain save.
      if (await this.parts.probe.isSameFile(session.filePath, destination)) return this.saveNow();
      session.post({ type: "saveStart", totalBytes: session.index.totalBytes });
      let outcome: SaveOutcome;
      try {
        await this.disk.beforeSave();
        const options = { destination, durable: settings.durableSave(), onProgress: this.progress() };
        outcome = await this.parts.writer.save(session.filePath, session.overlay, session.index, options);
      } catch (error) {
        session.post({ type: "saveError", message: describeWrite(this.context, error) });
        throw error;
      }
      session.overlay.reset();
      session.overlayEpoch++;
      session.rev++;
      // A new revision: the view reads the document's own file again.
      session.post({ type: "saved", totalLines: session.virtualTotal(), totalBytes: outcome.newSize, rev: session.rev, seen: session.editsSeen });
    });
  }

  /** Runs in the queue. The reader stays open while the new content is
   *  written next to the file, so scrolling works during a long save; it
   *  is released for the rename only, and not at all for an in place save. */
  private async saveNow(): Promise<void> {
    const { session } = this.context;
    if (!session.overlay.isDirty()) return;
    session.post({ type: "saveStart", totalBytes: session.index.totalBytes });
    const release: { done: boolean; again?: SearchJob } = { done: false };
    try {
      await this.disk.beforeSave();
      const outcome = await this.parts.writer.save(session.filePath, session.overlay, session.index, this.options(release));
      // From here on the file holds the edits.
      session.overlay.reset();
      session.overlayEpoch++;
      await this.refreshIndex(outcome);
    } catch (error) {
      if (release.done) await this.parts.files.reacquire(release.again);
      session.post({ type: "saveError", message: describeWrite(this.context, error) });
      throw error;
    }
    if (release.done) await this.parts.files.reacquire(release.again);
    // Written in place, the file was never released: its search runs again all the same.
    else await this.parts.files.searchAgain();
    // The same revision: the document reads exactly as before, from disk.
    session.post({ type: "saved", totalLines: session.index.totalLines, totalBytes: session.index.totalBytes, rev: session.rev, seen: session.editsSeen });
  }

  /** The bytes written, at each new 0.1 %. */
  private progress(): ByteProgress {
    const { session } = this.context;
    const gate = new PermilleGate();
    return (done, total) => {
      if (gate.pass(done, total)) session.post({ type: "saveProgress", bytesProcessed: done, totalBytes: total });
    };
  }

  private options(release: { done: boolean; again?: SearchJob }): SaveOptions {
    const { settings } = this.context;
    return {
      onProgress: this.progress(),
      beforeCommit: async () => {
        release.done = true;
        release.again = await this.parts.files.release();
      },
      durable: settings.durableSave(),
    };
  }

  /** The index is patched in place rather than rebuilt (seconds saved on
   *  30 GB), lines added or removed included; it is rebuilt only when the
   *  patch would degrade it, or when the file grew behind the host's back. */
  private async refreshIndex(outcome: SaveOutcome): Promise<void> {
    const { session } = this.context;
    if (outcome.inPlace) {
      void this.parts.files.refreshIdentity();
      return;
    }
    const { shifts } = outcome;
    if (shifts === null || shifts.some((shift) => shift.deltaLines !== 0)) session.lineEpoch++;
    const patched = shifts !== null && patchSparseIndex(session.index, shifts, outcome.newSize, outcome.endsWithNewline);
    if (!patched) await this.reindexAfterWrite();
  }

  /** The save itself succeeded: a failure here is no failed save. The index
   *  is emptied, never left describing the old content, and the user is
   *  told to reopen the file. */
  private async reindexAfterWrite(): Promise<void> {
    const { session, translator } = this.context;
    session.post({ type: "saveStage", stage: "reindex" });
    // What comes back from disk may be more than what was shown.
    session.rev++;
    try {
      await this.parts.files.buildIndex();
    } catch (error) {
      session.index.reset();
      if (!session.disposed) {
        session.post({ type: "error", message: translator.t("The file was saved, but could not be read back ({0}). Reopen it.", describe(this.context, error)) });
      }
    }
  }
}

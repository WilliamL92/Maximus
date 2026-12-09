import { patchSparseIndex } from "../../domain/index/patch-sparse-index";
import { PermilleGate } from "../../domain/progress/PermilleGate";
import { describeError } from "./describe-error";
import { OverlayWriter, SaveOutcome } from "../ports/DocumentWriters";
import { IndexBuilder } from "../ports/IndexBuilder";
import { EditorContext } from "./EditorContext";

/** Writes the edits into the file, then brings the index up to date the
 *  cheapest way the save allows: keep it, shift it, or rebuild it. */
export class SaveDocument {
  constructor(
    private readonly context: EditorContext,
    private readonly writer: OverlayWriter,
    private readonly indexBuilder: IndexBuilder,
  ) {}

  async execute(): Promise<void> {
    const { session } = this.context;
    if (!session.overlay.isDirty()) return;
    session.post({ type: "saveStart", totalBytes: session.index.totalBytes });
    try {
      // The reader would keep reading the old file after the rename.
      await session.closeReader();
      const gate = new PermilleGate();
      const outcome = await this.writer.save(session.filePath, session.overlay, session.index, (done, total) => {
        if (gate.pass(done, total)) session.post({ type: "saveProgress", bytesProcessed: done, totalBytes: total });
      });
      session.overlay.reset();
      await this.refreshIndex(outcome);
      await session.openReader();
      session.post({ type: "saved", totalLines: session.index.totalLines, totalBytes: session.index.totalBytes });
    } catch (error) {
      session.post({ type: "saveError", message: describeError(error, this.context.translator) });
      if (!session.reader) await session.openReader().catch(() => undefined);
      throw error;
    }
  }

  private async refreshIndex(outcome: SaveOutcome): Promise<void> {
    const { session, settings } = this.context;
    if (outcome.inPlace) return;
    if (outcome.shifts) {
      patchSparseIndex(session.index, outcome.shifts);
      session.index.totalBytes = await this.writer.sizeOf(session.filePath);
      return;
    }
    session.index.reset();
    session.post({ type: "saveStage", stage: "reindex" });
    await this.indexBuilder.build(session.filePath, session.index, settings.searchWorkers());
  }
}

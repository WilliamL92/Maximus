import { PermilleGate } from "../../domain/progress/PermilleGate";
import { describeError } from "./describe-error";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { ReplaceWriter } from "../ports/DocumentWriters";
import { ReplaceConfirmation } from "../ports/HostServices";
import { IndexBuilder } from "../ports/IndexBuilder";
import { EditorContext } from "./EditorContext";

/** Rewrites every match in the file on disk, streaming, then indexes the
 *  new file. Unsaved edits would be lost in the rewrite, so it refuses to
 *  run while there are any. */
export class ReplaceAll {
  constructor(
    private readonly context: EditorContext,
    private readonly writer: ReplaceWriter,
    private readonly indexBuilder: IndexBuilder,
    private readonly confirmation: ReplaceConfirmation,
  ) {}

  async confirmThenRun(query: ReplaceQuery): Promise<void> {
    if (await this.confirmation.confirm(query.query, query.replacement)) await this.execute(query);
    else this.context.session.post({ type: "replaceCancelled" });
  }

  async execute(query: ReplaceQuery): Promise<void> {
    const { session, translator } = this.context;
    try {
      if (session.overlay.isDirty()) {
        const message = translator.t("Save your pending changes (Ctrl+S) before running Replace All.");
        session.post({ type: "replaceError", message });
        return;
      }
      const gate = new PermilleGate();
      const { replacements } = await this.writer.replaceAll(
        session.filePath,
        query,
        (bytesProcessed, totalBytes, done) => {
          if (gate.pass(bytesProcessed, totalBytes, done)) {
            session.post({ type: "replaceProgress", bytesProcessed, totalBytes, replacements: done });
          }
        },
        () => session.closeReader(),
      );
      await this.reindex();
      session.post({ type: "replaceDone", replacements, totalLines: session.index.totalLines, totalBytes: session.index.totalBytes });
    } catch (error) {
      session.post({ type: "replaceError", message: describeError(error, translator) });
      if (!session.reader) await session.openReader().catch(() => undefined);
    }
  }

  /** Line numbers and sizes changed: the index starts over, its progress
   *  shown on the same bar so the replace does not look stuck. */
  private async reindex(): Promise<void> {
    const { session, settings } = this.context;
    await session.closeReader();
    session.index.reset();
    session.post({ type: "replaceStage", stage: "reindex" });
    const gate = new PermilleGate();
    await this.indexBuilder.build(session.filePath, session.index, settings.searchWorkers(), (progress) => {
      const { bytesRead, totalBytes } = progress;
      if (gate.pass(bytesRead, totalBytes)) {
        session.post({ type: "replaceProgress", stage: "reindex", bytesProcessed: bytesRead, totalBytes });
      }
    });
    await session.openReader();
  }
}

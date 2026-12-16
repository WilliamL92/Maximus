import { PermilleGate } from "../../domain/progress/PermilleGate";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { ReplaceConfirmation } from "../ports/HostServices";
import { ReplaceEngine, ReplaceHooks } from "../ports/ReplaceEngine";
import { describeWrite, EditorContext } from "./EditorContext";
import { FileAccess } from "./FileAccess";

export interface ReplacePorts {
  engine: ReplaceEngine;
  confirmation: ReplaceConfirmation;
}

/** Rewrites every match in the file on disk, in a worker; the index of the
 *  new file comes back with it. Unsaved edits would be lost in the
 *  rewrite, so it refuses to run while there are any. */
export class ReplaceAll {
  constructor(
    private readonly context: EditorContext,
    private readonly ports: ReplacePorts,
    private readonly files: FileAccess,
  ) {}

  /** Both message kinds go through the dialog: the file is never
   *  rewritten on the webview's word alone. `query` is null when the
   *  message was malformed. */
  async confirmThenRun(query: ReplaceQuery | null, asked: "confirmReplaceAll" | "replaceAll"): Promise<void> {
    const { session, translator } = this.context;
    if (!query) {
      if (asked === "replaceAll") session.post({ type: "replaceError", message: translator.t("Invalid query or replacement.") });
      else session.post({ type: "replaceCancelled" });
      return;
    }
    const confirmed = await this.ports.confirmation.confirm(query.query, query.replacement);
    if (!confirmed || session.disposed) {
      session.post({ type: "replaceCancelled" });
      return;
    }
    await session.queue.run(() => this.run(query));
  }

  /** Runs in the queue. The reader stays open while the worker writes the
   *  new file next to the old one: lines keep coming. It is released only
   *  for the rename. */
  private async run(query: ReplaceQuery): Promise<void> {
    const { session, translator } = this.context;
    if (session.disposed) return;
    if (session.overlay.isDirty()) {
      session.post({ type: "replaceError", message: translator.t("Save your pending changes (Ctrl+S) before running Replace All.") });
      return;
    }
    let released = false;
    const hooks = this.hooks(() => {
      released = true;
    });
    try {
      const linesBefore = session.index.totalLines;
      // First sign of life: the webview stops editing from here on.
      session.post({ type: "replaceProgress", bytesProcessed: 0, totalBytes: session.index.totalBytes, replacements: 0 });
      const outcome = await this.ports.engine.replaceAll({ path: session.filePath, index: session.index }, query, hooks);
      if (outcome.changed) {
        // The hits, the undo steps and whatever the webview sent meanwhile
        // describe the previous content.
        session.hitCounts = undefined;
        session.overlayEpoch++;
        session.rev++;
      }
      if (session.index.totalLines !== linesBefore) session.lineEpoch++;
      const { totalLines, totalBytes } = session.index;
      session.post({ type: "replaceDone", replacements: outcome.replacements, totalLines, totalBytes, rev: session.rev, seen: session.editsSeen });
    } catch (error) {
      if (!session.disposed) session.post({ type: "replaceError", message: describeWrite(this.context, error) });
    } finally {
      // The file reopens even on error, so the editor stays usable.
      if (released) await this.files.reacquire();
    }
  }

  private hooks(onRelease: () => void): ReplaceHooks {
    const { session, settings } = this.context;
    const gate = new PermilleGate();
    return {
      onProgress: (bytesProcessed, totalBytes, replacements) => {
        if (gate.pass(bytesProcessed, totalBytes, replacements)) session.post({ type: "replaceProgress", bytesProcessed, totalBytes, replacements });
      },
      // The webview searches again by itself once the replace is done: the
      // search cut short here need not resume.
      beforeCommit: async () => {
        onRelease();
        await this.files.release();
      },
      abort: session.lifetime,
      durable: settings.durableSave(),
    };
  }
}

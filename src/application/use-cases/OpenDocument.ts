import { detectLanguage } from "../../domain/language/detect-language";
import { canRestore } from "../../domain/overlay/backup-file";
import { TempSweeper } from "../ports/HostServices";
import { describe, EditorContext } from "./EditorContext";
import { FileAccess } from "./FileAccess";

const handshakeTimeoutMs = 3000;

function readyOrTimeout(ready: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, handshakeTimeoutMs);
  });
  return Promise.race([ready, timeout]).finally(() => clearTimeout(timer));
}

/** Indexes the file once the webview listens, then opens it for reading.
 *  Progress sent before the handshake would be lost, so it waits for the
 *  webview, but never more than 3 s. The document is indexed once, even
 *  when VS Code hands it a new panel later (moved to another window). */
export class OpenDocument {
  constructor(
    private readonly context: EditorContext,
    private readonly files: FileAccess,
    private readonly sweeper: TempSweeper,
  ) {}

  async execute(webviewReady: Promise<void>): Promise<void> {
    const { session, translator } = this.context;
    await readyOrTimeout(webviewReady);
    if (session.disposed) return;
    session.bootstrap ??= this.bootstrap();
    await session.bootstrap;
    if (session.disposed) return;
    if (session.bootstrapError !== undefined) {
      session.post({ type: "error", message: translator.t("Open failed: {0}", session.bootstrapError) });
      return;
    }
    session.post({
      type: "ready",
      totalLines: session.virtualTotal(),
      totalBytes: session.index.totalBytes,
      fileName: session.fileName,
      language: detectLanguage(session.fileName),
      rev: session.rev,
      seen: session.editsSeen,
    });
    if (session.overlay.isDirty()) session.post({ type: "dirty", dirty: true });
  }

  /** Never rejects: a failure is kept in `bootstrapError`. */
  private async bootstrap(): Promise<void> {
    const { session } = this.context;
    try {
      void this.sweepLeftovers();
      session.post({ type: "indexing", state: "start" });
      await this.files.buildIndex(({ bytesRead, totalBytes, linesIndexed }) =>
        session.post({ type: "indexing", state: "progress", bytesRead, totalBytes, linesIndexed }),
      );
      await session.openReader();
      this.restoreBackup();
    } catch (error) {
      if (!session.disposed) session.bootstrapError = describe(this.context, error);
    }
  }

  private restoreBackup(): void {
    const { session } = this.context;
    const backup = session.pendingRestore;
    session.pendingRestore = undefined;
    const { identity } = session;
    if (backup && identity && canRestore(backup, identity, session.index.totalLines)) session.overlay.restore(backup.overlay);
  }

  /** Temporary files of an interrupted save; those too recent to be sure
   *  nobody writes them are looked at again once. */
  private async sweepLeftovers(): Promise<void> {
    const { session } = this.context;
    const again = await this.sweeper.sweep(session.filePath).catch(() => 0);
    if (again <= 0 || session.disposed) return;
    const timer = setTimeout(() => void this.sweeper.sweep(session.filePath).catch(() => 0), again);
    timer.unref?.();
    session.onDispose(() => clearTimeout(timer));
  }
}

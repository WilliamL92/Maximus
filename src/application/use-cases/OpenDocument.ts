import { detectLanguage } from "../../domain/language/detect-language";
import { PermilleGate } from "../../domain/progress/PermilleGate";
import { TempSweeper } from "../ports/HostServices";
import { IndexBuilder } from "../ports/IndexBuilder";
import { describeError } from "./describe-error";
import { EditorContext } from "./EditorContext";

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
 *  webview, but never more than 3 s. */
export class OpenDocument {
  constructor(
    private readonly context: EditorContext,
    private readonly indexBuilder: IndexBuilder,
    private readonly sweeper: TempSweeper,
  ) {}

  async execute(webviewReady: Promise<void>): Promise<void> {
    const { session, translator, settings } = this.context;
    try {
      void this.sweeper.sweep(session.filePath);
      await readyOrTimeout(webviewReady);
      session.post({ type: "indexing", state: "start" });
      const gate = new PermilleGate();
      await this.indexBuilder.build(session.filePath, session.index, settings.searchWorkers(), (progress) => {
        const { bytesRead, totalBytes, linesIndexed } = progress;
        if (gate.pass(bytesRead, totalBytes)) {
          session.post({ type: "indexing", state: "progress", bytesRead, totalBytes, linesIndexed });
        }
      });
      await session.openReader();
      session.post({
        type: "ready",
        totalLines: session.index.totalLines,
        totalBytes: session.index.totalBytes,
        fileName: session.fileName,
        language: detectLanguage(session.fileName),
      });
    } catch (error) {
      session.post({ type: "error", message: translator.t("Open failed: {0}", describeError(error, translator)) });
    }
  }
}

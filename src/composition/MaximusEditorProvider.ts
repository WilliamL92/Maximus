import { basename } from "node:path";
import * as vscode from "vscode";
import { GoToLineCommand } from "../adapters/vscode/GoToLineCommand";
import { keepEditorOpen } from "../adapters/vscode/keep-editor-open";
import { renderPage } from "../adapters/vscode/page-html";
import { VscodeWebviewChannel } from "../adapters/vscode/VscodeWebviewChannel";
import { WorkerPool } from "../adapters/workers/WorkerPool";
import { WebviewRouter } from "../application/router/WebviewRouter";
import { DocumentSession } from "../application/state/DocumentSession";
import { translateWebviewText } from "../protocol/webview-text";
import { createHostPorts, HostPorts } from "./host-ports";
import { DocumentChanges, MaximusDocument } from "./MaximusDocument";

function isReadySignal(message: unknown): boolean {
  return typeof message === "object" && message !== null && (message as { type?: unknown }).type === "webviewReady";
}

/** Wires one editor per file: the document's use cases, the webview page,
 *  and the message router between them. */
export class MaximusEditorProvider implements vscode.CustomEditorProvider<MaximusDocument> {
  static readonly viewType = "maximus.editor";
  private readonly changes: DocumentChanges = new vscode.EventEmitter();
  readonly onDidChangeCustomDocument = this.changes.event as vscode.Event<vscode.CustomDocumentEditEvent<MaximusDocument>>;

  static register(context: vscode.ExtensionContext, goToLine: GoToLineCommand): vscode.Disposable {
    const pool = new WorkerPool();
    const provider = new MaximusEditorProvider(context.extensionUri, createHostPorts(pool), goToLine);
    const registration = vscode.window.registerCustomEditorProvider(MaximusEditorProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    });
    return {
      dispose: () => {
        registration.dispose();
        pool.dispose();
      },
    };
  }

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly ports: HostPorts,
    private readonly goToLine: GoToLineCommand,
  ) {}

  async openCustomDocument(uri: vscode.Uri, openContext: vscode.CustomDocumentOpenContext): Promise<MaximusDocument> {
    const { settings, readers } = this.ports;
    const session = new DocumentSession(uri.fsPath, basename(uri.fsPath), settings.indexEveryNLines(), readers);
    const document = new MaximusDocument(uri, session, this.changes, this.ports);
    if (openContext.backupId) await document.useCases.keep.loadBackup(openContext.backupId);
    return document;
  }

  /** Returns at once and indexes in the background: awaiting here would
   *  keep VS Code's loading screen up for the whole indexing. */
  async resolveCustomEditor(document: MaximusDocument, panel: vscode.WebviewPanel): Promise<void> {
    const { session, useCases } = document;
    const { settings } = this.ports;
    const bufferLines = settings.bufferLines();
    const tabSize = settings.tabSize(document.uri);
    const mediaRoot = vscode.Uri.joinPath(this.extensionUri, "media");
    panel.webview.options = { enableScripts: true, localResourceRoots: [mediaRoot] };
    const router = new WebviewRouter(document.context, useCases);
    let ready = () => undefined as void;
    const webviewReady = new Promise<void>((resolve) => (ready = resolve));
    const subscription = panel.webview.onDidReceiveMessage((message: unknown) => {
      if (isReadySignal(message)) return ready();
      router.dispatch(message).catch((error: unknown) => console.error("Maximus:", error));
    });
    const channel = new VscodeWebviewChannel(panel.webview);
    session.channel = channel;
    this.goToLine.follow(panel, channel);
    panel.onDidDispose(() => {
      subscription.dispose();
      // A newer panel may show the document by now.
      if (session.channel === channel) session.channel = undefined;
    });
    const { fileName } = session;
    const text = translateWebviewText((english) => this.ports.translator.t(english));
    const language = vscode.env.language;
    keepEditorOpen(panel, document.uri, MaximusEditorProvider.viewType);
    panel.webview.html = renderPage({ webview: panel.webview, mediaRoot, fileName, bufferLines, tabSize, language, text });
    void useCases.open.execute(webviewReady);
  }

  saveCustomDocument(document: MaximusDocument): Promise<void> {
    return document.useCases.save.execute();
  }

  saveCustomDocumentAs(document: MaximusDocument, destination: vscode.Uri): Promise<void> {
    return document.useCases.save.saveAs(destination.fsPath);
  }

  revertCustomDocument(document: MaximusDocument): Promise<void> {
    return document.useCases.keep.revert();
  }

  async backupCustomDocument(
    document: MaximusDocument,
    context: vscode.CustomDocumentBackupContext,
  ): Promise<vscode.CustomDocumentBackup> {
    const remove = await document.useCases.keep.backup(context.destination.fsPath);
    return { id: context.destination.toString(), delete: remove };
  }
}

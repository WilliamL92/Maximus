import * as vscode from "vscode";
import { WebviewChannel } from "../../application/ports/WebviewChannel";
import { HostEvent } from "../../protocol/HostEvent";

export class VscodeWebviewChannel implements WebviewChannel {
  constructor(private readonly webview: vscode.Webview) {}

  /** Never throws: the panel may be gone in the meantime. */
  post(event: HostEvent): void {
    try {
      Promise.resolve(this.webview.postMessage(event)).catch(() => undefined);
    } catch {
      // Disposed: nobody is left to tell.
    }
  }
}

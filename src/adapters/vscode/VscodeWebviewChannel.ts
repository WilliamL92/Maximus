import * as vscode from "vscode";
import { WebviewChannel } from "../../application/ports/WebviewChannel";
import { HostEvent } from "../../protocol/HostEvent";

export class VscodeWebviewChannel implements WebviewChannel {
  constructor(private readonly webview: vscode.Webview) {}

  post(event: HostEvent): void {
    Promise.resolve(this.webview.postMessage(event)).catch(() => undefined);
  }
}

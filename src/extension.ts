import * as vscode from "vscode";
import { MaximusEditorProvider } from "./composition/MaximusEditorProvider";

async function openWithMaximus(uri?: vscode.Uri): Promise<void> {
  const target = uri ?? vscode.window.activeTextEditor?.document.uri;
  if (!target) {
    void vscode.window.showWarningMessage(vscode.l10n.t("No file selected."));
    return;
  }
  await vscode.commands.executeCommand("vscode.openWith", target, MaximusEditorProvider.viewType);
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(MaximusEditorProvider.register(context));
  context.subscriptions.push(vscode.commands.registerCommand("maximus.openWith", openWithMaximus));
}

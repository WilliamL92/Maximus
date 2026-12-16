import * as vscode from "vscode";
import { GoToLineCommand } from "./adapters/vscode/GoToLineCommand";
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
  const goToLine = new GoToLineCommand();
  context.subscriptions.push(MaximusEditorProvider.register(context, goToLine));
  context.subscriptions.push(vscode.commands.registerCommand("maximus.openWith", openWithMaximus));
  context.subscriptions.push(vscode.commands.registerCommand(GoToLineCommand.id, () => goToLine.run()));
}

import * as vscode from "vscode";

/** A preview tab gives way to the next file opened from the Explorer, and
 *  a file of hundreds of GB would be indexed again: the editor is kept
 *  open, as a double click would, the first time it shows. VS Code keeps
 *  only the active editor, and a kept one never goes back to preview. */
export function keepEditorOpen(panel: vscode.WebviewPanel, file: vscode.Uri, viewType: string): void {
  const isThisTab = (tab: vscode.Tab | undefined): tab is vscode.Tab =>
    tab !== undefined && tab.input instanceof vscode.TabInputCustom && tab.input.viewType === viewType && tab.input.uri.toString() === file.toString();
  const subscriptions: vscode.Disposable[] = [];
  const stop = (): void => {
    for (const subscription of subscriptions.splice(0)) subscription.dispose();
  };
  const check = (): void => {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    if (!panel.active || !isThisTab(tab)) return;
    if (tab.isPreview) void vscode.commands.executeCommand("workbench.action.keepEditor");
    stop();
  };
  subscriptions.push(panel.onDidChangeViewState(check), vscode.window.tabGroups.onDidChangeTabs(check), panel.onDidDispose(stop));
  check();
}

import * as vscode from "vscode";
import { Clipboard, ReplaceConfirmation, SaveCommand, Settings, Translator } from "../../application/ports/HostServices";

function section(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("maximus");
}

/** Read on each use, so a changed setting applies to the next operation. */
export class VscodeSettings implements Settings {
  searchWorkers(): number {
    return section().get<number>("searchWorkers", 0);
  }

  indexEveryNLines(): number {
    return section().get<number>("indexEveryNLines", 1000);
  }

  bufferLines(): number {
    return section().get<number>("bufferLines", 20);
  }

  /** The editor's own setting, as it applies to the file. */
  tabSize(file: vscode.Uri): number {
    return vscode.workspace.getConfiguration("editor", file).get<number>("tabSize", 4);
  }

  durableSave(): boolean {
    return section().get<boolean>("durableSave", false) === true;
  }
}

export class VscodeTranslator implements Translator {
  t(message: string, ...args: Array<string | number>): string {
    return vscode.l10n.t(message, ...args);
  }
}

const maxShownChars = 200;

/** A query of 64 KiB would not fit in a dialog. */
function ellipsize(text: string): string {
  return text.length > maxShownChars ? `${text.slice(0, maxShownChars)}…` : text;
}

/** A modal VS Code dialog: a webview cannot show window.confirm. */
export class VscodeReplaceConfirmation implements ReplaceConfirmation {
  async confirm(query: string, replacement: string): Promise<boolean> {
    const replaceAll = vscode.l10n.t("Replace All");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t("Replace all occurrences of “{0}” with “{1}” in the entire file?", ellipsize(query), ellipsize(replacement)),
      { modal: true, detail: vscode.l10n.t("The operation rewrites the file on disk (streaming, low RAM).") },
      replaceAll,
    );
    return choice === replaceAll;
  }
}

/** The editor's own Save, which calls the document's save and clears the
 *  modified dot. */
export class VscodeSaveCommand implements SaveCommand {
  async run(): Promise<void> {
    await vscode.commands.executeCommand("workbench.action.files.save");
  }
}

export class VscodeClipboard implements Clipboard {
  async writeText(text: string): Promise<void> {
    await vscode.env.clipboard.writeText(text);
  }
}

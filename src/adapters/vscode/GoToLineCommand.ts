import type * as vscode from "vscode";
import { WebviewChannel } from "../../application/ports/WebviewChannel";

interface ShownEditor {
  readonly panel: vscode.WebviewPanel;
  readonly channel: WebviewChannel;
}

/** Ctrl+G while a Maximus editor is the active one: \`package.json\` binds
 *  it here. Every key pressed in a webview reaches VS Code too, whose own
 *  Go to Line knows only text editors and would take the focus from the
 *  page's bar (ADR 0021). */
export class GoToLineCommand {
  static readonly id = "maximus.goToLine";
  private active: ShownEditor | undefined;

  /** Keeps track of the Maximus editor made active last. */
  follow(panel: vscode.WebviewPanel, channel: WebviewChannel): void {
    const editor = { panel, channel };
    const note = (): void => {
      if (panel.active) this.active = editor;
    };
    note();
    panel.onDidChangeViewState(note);
    panel.onDidDispose(() => {
      if (this.active === editor) this.active = undefined;
    });
  }

  /** From the Explorer or a panel too: the page takes the keys. */
  run(): void {
    const editor = this.active;
    if (!editor) return;
    editor.panel.reveal(undefined, false);
    editor.channel.post({ type: "openGoto" });
  }
}

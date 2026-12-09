import * as vscode from "vscode";
import { EditHistory } from "../application/ports/HostServices";
import { DocumentSession } from "../application/state/DocumentSession";
import { buildUseCases, DocumentUseCases } from "./document-use-cases";
import { HostPorts } from "./host-ports";

export type DocumentChanges = vscode.EventEmitter<vscode.CustomDocumentEditEvent<MaximusDocument>>;

/** VS Code's handle on an open file. Its edits join the editor's undo
 *  stack through `record`. */
export class MaximusDocument implements vscode.CustomDocument, EditHistory {
  readonly useCases: DocumentUseCases;

  constructor(
    readonly uri: vscode.Uri,
    readonly session: DocumentSession,
    private readonly changes: DocumentChanges,
    ports: HostPorts,
  ) {
    this.useCases = buildUseCases(session, this, ports);
  }

  record(undo: () => void, redo: () => void, label: string): void {
    this.changes.fire({ document: this, undo, redo, label });
  }

  dispose(): void {
    this.session.dispose();
  }
}

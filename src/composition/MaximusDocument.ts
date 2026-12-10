import * as vscode from "vscode";
import { EditHistory } from "../application/ports/HostServices";
import { DocumentSession } from "../application/state/DocumentSession";
import { EditorContext } from "../application/use-cases/EditorContext";
import { buildUseCases, contextFor, DocumentUseCases } from "./document-use-cases";
import { HostPorts } from "./host-ports";

/** An edit carries undo and redo; a bare `{ document }` only says that the
 *  content changed. VS Code tells the two apart at run time. */
type DocumentChange = vscode.CustomDocumentEditEvent<MaximusDocument> | vscode.CustomDocumentContentChangeEvent<MaximusDocument>;
export type DocumentChanges = vscode.EventEmitter<DocumentChange>;

const ignore = (): void => undefined;

/** VS Code's handle on an open file. Its edits join the editor's undo
 *  stack through `record`. */
export class MaximusDocument implements vscode.CustomDocument, EditHistory {
  readonly context: EditorContext;
  readonly useCases: DocumentUseCases;

  constructor(
    readonly uri: vscode.Uri,
    readonly session: DocumentSession,
    private readonly changes: DocumentChanges,
    ports: HostPorts,
  ) {
    this.context = contextFor(session, this, ports);
    this.useCases = buildUseCases(this.context, ports);
  }

  record(undo: () => Promise<void>, redo: () => Promise<void>, label: string): void {
    this.changes.fire({ document: this, undo, redo, label });
  }

  changed(): void {
    this.changes.fire({ document: this });
  }

  /** Any command makes the trip, even one that does not exist. */
  roundTrip(): Promise<void> {
    return Promise.resolve(vscode.commands.executeCommand("noop")).then(ignore, ignore);
  }

  dispose(): void {
    this.session.dispose();
  }
}

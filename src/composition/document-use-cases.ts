import { EditHistory } from "../application/ports/HostServices";
import { RouterUseCases } from "../application/router/WebviewRouter";
import { DocumentSession } from "../application/state/DocumentSession";
import { HistorySync } from "../application/state/HistorySync";
import { CopyText } from "../application/use-cases/CopyText";
import { EditLine } from "../application/use-cases/EditLine";
import { EditorContext } from "../application/use-cases/EditorContext";
import { EditRange } from "../application/use-cases/EditRange";
import { EditReplies } from "../application/use-cases/EditReplies";
import { FileAccess } from "../application/use-cases/FileAccess";
import { FindNext } from "../application/use-cases/FindNext";
import { KeepDocument } from "../application/use-cases/KeepDocument";
import { OpenDocument } from "../application/use-cases/OpenDocument";
import { OriginalLines } from "../application/use-cases/OriginalLines";
import { QueryHits } from "../application/use-cases/QueryHits";
import { ReadLines } from "../application/use-cases/ReadLines";
import { ReplaceAll } from "../application/use-cases/ReplaceAll";
import { RunSearch } from "../application/use-cases/RunSearch";
import { SaveDocument } from "../application/use-cases/SaveDocument";
import { UndoRecorder } from "../application/use-cases/UndoRecorder";
import { HostPorts } from "./host-ports";

export interface DocumentUseCases extends RouterUseCases {
  open: OpenDocument;
  save: SaveDocument;
}

export function contextFor(session: DocumentSession, editor: EditHistory, ports: HostPorts): EditorContext {
  const history = new HistorySync(editor, session.queue, () => session.overlay.isDirty());
  session.onDispose(() => history.dispose());
  return { session, translator: ports.translator, settings: ports.settings, history, windows: process.platform === "win32" };
}

export function buildUseCases(context: EditorContext, ports: HostPorts): DocumentUseCases {
  const { session } = context;
  const { probe } = ports;
  const replies = new EditReplies(context);
  const tools = { replies, undo: new UndoRecorder(context, replies), lines: new OriginalLines(session) };
  const editLine = new EditLine(context, tools);
  const runSearch = new RunSearch(context, ports.searchEngine, ports.clock);
  const files = new FileAccess(context, { indexBuilder: ports.indexBuilder, probe }, runSearch);
  const { backups, saveCommand } = ports;
  return {
    open: new OpenDocument(context, files, ports.sweeper),
    readLines: new ReadLines(session),
    editLine,
    editRange: new EditRange(context, tools, editLine),
    replies,
    runSearch,
    queryHits: new QueryHits(context, ports.searchEngine),
    findNext: new FindNext(context, ports.matchFinder, tools.lines),
    copyText: new CopyText(session, { clipboard: ports.clipboard, mark: ports.cutMark }),
    replaceAll: new ReplaceAll(context, { engine: ports.replaceEngine, confirmation: ports.confirmation }, files),
    save: new SaveDocument(context, { writer: ports.overlayWriter, probe, files, replies }),
    keep: new KeepDocument(context, { backups, saveCommand, probe, files, replies }),
  };
}

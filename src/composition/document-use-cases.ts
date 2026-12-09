import { EditHistory } from "../application/ports/HostServices";
import { RouterUseCases } from "../application/router/WebviewRouter";
import { DocumentSession } from "../application/state/DocumentSession";
import { EditLine } from "../application/use-cases/EditLine";
import { EditRange } from "../application/use-cases/EditRange";
import { KeepDocument } from "../application/use-cases/KeepDocument";
import { OpenDocument } from "../application/use-cases/OpenDocument";
import { QueryHits } from "../application/use-cases/QueryHits";
import { ReadLines } from "../application/use-cases/ReadLines";
import { ReplaceAll } from "../application/use-cases/ReplaceAll";
import { RunSearch } from "../application/use-cases/RunSearch";
import { SaveDocument } from "../application/use-cases/SaveDocument";
import { HostPorts } from "./host-ports";

export interface DocumentUseCases extends RouterUseCases {
  open: OpenDocument;
  save: SaveDocument;
}

export function buildUseCases(session: DocumentSession, history: EditHistory, ports: HostPorts): DocumentUseCases {
  const context = { session, translator: ports.translator, settings: ports.settings };
  const { copier, backups, saveCommand } = ports;
  return {
    open: new OpenDocument(context, ports.indexBuilder, ports.sweeper),
    readLines: new ReadLines(session),
    editLine: new EditLine(context, history),
    editRange: new EditRange(context, history),
    runSearch: new RunSearch(context, ports.searchEngine, ports.clock),
    queryHits: new QueryHits(session),
    replaceAll: new ReplaceAll(context, ports.replaceWriter, ports.indexBuilder, ports.confirmation),
    save: new SaveDocument(context, ports.overlayWriter, ports.indexBuilder),
    keep: new KeepDocument(context, { copier, backups, saveCommand }),
  };
}

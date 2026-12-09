import { Translator } from "../ports/HostServices";
import { DocumentSession } from "../state/DocumentSession";
import { EditLine } from "../use-cases/EditLine";
import { EditRange } from "../use-cases/EditRange";
import { KeepDocument } from "../use-cases/KeepDocument";
import { QueryHits } from "../use-cases/QueryHits";
import { ReadLines } from "../use-cases/ReadLines";
import { ReplaceAll } from "../use-cases/ReplaceAll";
import { RunSearch } from "../use-cases/RunSearch";
import * as parse from "./parse-request";

export interface RouterUseCases {
  readLines: ReadLines;
  editLine: EditLine;
  editRange: EditRange;
  runSearch: RunSearch;
  queryHits: QueryHits;
  replaceAll: ReplaceAll;
  keep: KeepDocument;
}

type Handler = (message: parse.Message) => Promise<void> | void;

/** The host boundary: every webview message is checked for type, range and
 *  size here, and a message that fails is dropped without an answer
 *  unless the protocol defines one. */
export class WebviewRouter {
  private readonly handlers: ReadonlyMap<string, Handler>;

  constructor(
    private readonly session: DocumentSession,
    useCases: RouterUseCases,
    private readonly translator: Translator,
  ) {
    const { readLines, editLine, editRange, runSearch, queryHits, replaceAll, keep } = useCases;
    this.handlers = new Map<string, Handler>(Object.entries({
      requestLines: (message) => {
        const window = parse.lineWindowOf(message);
        if (window && parse.isRequestId(message.requestId)) return readLines.execute(window.start, window.end, message.requestId);
      },
      edit: (message) => {
        const { line, content } = message;
        if (parse.isLine(line, this.virtualTotal()) && parse.isText(content, parse.maxEditLength)) {
          return editLine.execute(line, content);
        }
      },
      editRange: (message) => {
        const range = parse.rangeOf(message, this.virtualTotal());
        const { replacement, requestId } = message;
        if (range && parse.isText(replacement, parse.maxEditLength) && parse.isRequestId(requestId)) {
          return editRange.execute(range, replacement, requestId);
        }
      },
      search: (message) => {
        const query = parse.searchQueryOf(message);
        if (query && parse.isRequestId(message.requestId)) return runSearch.execute(query, message.requestId);
      },
      queryHitsRange: (message) => {
        if (parse.isRequestId(message.requestId)) queryHits.range(message.requestId, parse.spanOf(message));
      },
      queryHitNav: (message) => {
        const { requestId, direction, currentIndex } = message;
        if (parse.isRequestId(requestId)) queryHits.navigate(requestId, direction, Number.isInteger(currentIndex) ? (currentIndex as number) : -1);
      },
      cancelSearch: () => this.session.cancelSearch(),
      confirmReplaceAll: (message) => {
        const query = parse.replaceQueryOf(message);
        if (query) return replaceAll.confirmThenRun(query);
        this.session.post({ type: "replaceCancelled" });
      },
      replaceAll: (message) => {
        const query = parse.replaceQueryOf(message);
        if (query) return replaceAll.execute(query);
        this.session.post({ type: "replaceError", message: this.translator.t("Invalid query or replacement.") });
      },
      save: () => keep.requestSave(),
    }));
  }

  async dispatch(message: unknown): Promise<void> {
    if (!parse.isMessage(message)) return;
    await this.handlers.get(message.type)?.(message);
  }

  private virtualTotal(): number {
    return this.session.overlay.virtualLineCount(this.session.originalTotal());
  }
}

import { CopyText } from "../use-cases/CopyText";
import { describe, EditorContext } from "../use-cases/EditorContext";
import { EditLine } from "../use-cases/EditLine";
import { EditRange } from "../use-cases/EditRange";
import { EditReplies } from "../use-cases/EditReplies";
import { FindNext } from "../use-cases/FindNext";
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
  replies: EditReplies;
  runSearch: RunSearch;
  queryHits: QueryHits;
  findNext: FindNext;
  copyText: CopyText;
  replaceAll: ReplaceAll;
  keep: KeepDocument;
}

type Handler = (message: parse.Message) => Promise<void> | void;

/** The host boundary: every webview message is checked for type, range and
 *  size here. A malformed edit is refused, so the webview drops it; any
 *  other message that fails is dropped unless the protocol has an answer. */
export class WebviewRouter {
  private readonly handlers: ReadonlyMap<string, Handler>;

  constructor(
    private readonly context: EditorContext,
    private readonly useCases: RouterUseCases,
  ) {
    const { readLines, editLine, editRange, runSearch, queryHits, findNext, copyText, replaceAll, keep } = useCases;
    this.handlers = new Map<string, Handler>(Object.entries({
      requestLines: (message) => {
        const window = parse.lineWindowOf(message);
        if (window && parse.isRequestId(message.requestId)) return readLines.execute(window.start, window.end, message.requestId);
      },
      edit: (message) => editLine.execute(parse.lineEditOf(message), message.rev),
      editRange: (message) => editRange.execute(parse.rangeEditOf(message), message.rev, parse.requestIdOf(message)),
      search: (message) => {
        const query = parse.searchQueryOf(message);
        if (query && parse.isRequestId(message.requestId)) runSearch.start(query, message.requestId);
      },
      queryHitsRange: (message) => {
        if (parse.isRequestId(message.requestId)) queryHits.range(message.requestId, parse.spanOf(message));
      },
      queryHitNav: (message) => {
        const { requestId, direction, currentIndex } = message;
        if (parse.isRequestId(requestId)) queryHits.navigate(requestId, direction, Number.isSafeInteger(currentIndex) ? (currentIndex as number) : -1);
      },
      cancelSearch: () => context.session.cancelSearch(),
      findNext: (message) => {
        const request = parse.findNextOf(message);
        if (request && parse.isRequestId(message.requestId)) findNext.start(request, message.requestId);
      },
      cancelFindNext: () => findNext.cancel(),
      copy: (message) => {
        const request = parse.copyOf(message);
        if (request && parse.isRequestId(message.requestId)) return copyText.execute(request, message.rev, message.requestId);
      },
      confirmReplaceAll: (message) => replaceAll.confirmThenRun(parse.replaceQueryOf(message), "confirmReplaceAll"),
      replaceAll: (message) => replaceAll.confirmThenRun(parse.replaceQueryOf(message), "replaceAll"),
      save: () => keep.requestSave(),
    }));
  }

  async dispatch(message: unknown): Promise<void> {
    if (!parse.isMessage(message) || this.context.session.disposed) return;
    try {
      await this.handlers.get(message.type)?.(message);
    } catch (error) {
      this.context.session.post({ type: "error", message: describe(this.context, error) });
      // An edit that failed half way must not leave the webview waiting
      // for its answer, nor showing what was not applied.
      if (message.type === "edit" || message.type === "editRange") this.useCases.replies.refuse(parse.requestIdOf(message));
    }
  }
}

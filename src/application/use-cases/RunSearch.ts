import { IntervalGate } from "../../domain/progress/IntervalGate";
import { PermilleGate } from "../../domain/progress/PermilleGate";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { Clock } from "../ports/HostServices";
import { SearchEngine } from "../ports/SearchEngine";
import { describeError } from "./describe-error";
import { EditorContext } from "./EditorContext";

const countIntervalMs = 80;

/** Searches the whole file in the workers; a new search stops the one
 *  before it. Only the count streams to the webview: the hits stay here,
 *  and the webview asks for the ones it shows. */
export class RunSearch {
  constructor(
    private readonly context: EditorContext,
    private readonly engine: SearchEngine,
    private readonly clock: Clock,
  ) {}

  async execute(query: SearchQuery, requestId: number): Promise<void> {
    const { session, translator, settings } = this.context;
    session.cancelSearch();
    const abort = { aborted: false };
    session.searchAbort = abort;
    session.hits = undefined;
    const countGate = new IntervalGate(countIntervalMs);
    const progressGate = new PermilleGate();
    try {
      const hits = await this.engine.search(
        { path: session.filePath, index: session.index },
        { ...query, workers: settings.searchWorkers() },
        {
          onCount: (count) => {
            if (!abort.aborted && countGate.pass(this.clock.now())) session.post({ type: "searchCount", requestId, count });
          },
          onProgress: (bytesRead, totalBytes) => {
            if (abort.aborted || !progressGate.pass(bytesRead, totalBytes)) return;
            session.post({ type: "searchProgress", requestId, bytesRead, totalBytes });
          },
        },
        abort,
      );
      if (abort.aborted) return;
      session.hits = hits;
      session.post({ type: "searchDone", requestId, totalHits: hits.count });
    } catch (error) {
      session.post({ type: "error", message: translator.t("Search failed: {0}", describeError(error, translator)) });
    }
  }
}

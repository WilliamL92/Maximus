import { AbortFlag, isAbortError } from "../../domain/cancel/AbortFlag";
import { IntervalGate } from "../../domain/progress/IntervalGate";
import { PermilleGate } from "../../domain/progress/PermilleGate";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { Clock } from "../ports/HostServices";
import { SearchEngine, SearchListener } from "../ports/SearchEngine";
import { SearchJob } from "../state/SearchJob";
import { describe, EditorContext } from "./EditorContext";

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

  start(query: SearchQuery, requestId: number): void {
    const { session } = this.context;
    session.cancelSearch();
    // The previous store is freed.
    session.hits = undefined;
    const job: SearchJob = { abort: new AbortFlag(), query, requestId, done: Promise.resolve(), started: false, finished: false };
    session.search = job;
    job.done = this.run(job);
  }

  private async run(job: SearchJob): Promise<void> {
    const { session, translator, settings } = this.context;
    const { abort, requestId } = job;
    try {
      // The file is never opened while it is replaced on disk.
      await session.gate.passed();
      if (abort.aborted || session.disposed) return;
      job.started = true;
      const file = { path: session.filePath, index: session.index };
      const hits = await this.engine.search(file, { ...job.query, workers: settings.searchWorkers() }, this.listener(job), abort);
      if (abort.aborted || session.search !== job) return;
      session.hits = hits;
      session.post({ type: "searchDone", requestId, totalHits: hits.count, truncated: hits.truncated });
    } catch (error) {
      if (abort.aborted || isAbortError(error)) return;
      session.post({ type: "error", message: translator.t("Search failed: {0}", describe(this.context, error)) });
      // Unsticks the webview's progress bar.
      session.post({ type: "searchDone", requestId, totalHits: 0 });
    } finally {
      job.finished = true;
    }
  }

  private listener({ abort, requestId }: SearchJob): SearchListener {
    const { session } = this.context;
    const countGate = new IntervalGate(countIntervalMs);
    const progressGate = new PermilleGate();
    return {
      onCount: (count) => {
        if (!abort.aborted && countGate.pass(this.clock.now())) session.post({ type: "searchCount", requestId, count });
      },
      onProgress: (bytesRead, totalBytes) => {
        if (abort.aborted || !progressGate.pass(bytesRead, totalBytes)) return;
        session.post({ type: "searchProgress", requestId, bytesRead, totalBytes });
      },
    };
  }
}

import { PermilleGate } from "../../domain/progress/PermilleGate";
import { FileProbe } from "../ports/FileProbe";
import { IndexBuilder, IndexProgress } from "../ports/IndexBuilder";
import { SearchJob } from "../state/SearchJob";
import { EditorContext } from "./EditorContext";
import { RunSearch } from "./RunSearch";

export interface FilePorts {
  indexBuilder: IndexBuilder;
  probe: FileProbe;
}

/** The document's hold on its file: the index, what the file looked like,
 *  and the handles to give back around a rename. */
export class FileAccess {
  constructor(
    private readonly context: EditorContext,
    private readonly ports: FilePorts,
    private readonly search: RunSearch,
  ) {}

  /** (Re)builds the index, and records which state of the file it
   *  describes. The webview's bar follows it at each 0.1 %, whether the file
   *  opens, changed on disk or was saved in a way the index cannot follow. */
  async buildIndex(): Promise<void> {
    const { session, settings } = this.context;
    const gate = new PermilleGate();
    const report = ({ bytesRead, totalBytes, linesIndexed }: IndexProgress): void => {
      if (gate.pass(bytesRead, totalBytes)) session.post({ type: "indexing", state: "progress", bytesRead, totalBytes, linesIndexed });
    };
    const options = { workers: settings.searchWorkers(), abort: session.lifetime };
    try {
      await this.ports.indexBuilder.build(session.filePath, session.index, options, report);
    } catch (error) {
      session.post({ type: "indexing", state: "stopped" });
      throw error;
    }
    await this.refreshIdentity();
  }

  /** A stat and a few small reads, in the background so a save need not
   *  wait for it: whoever needs the identity, or the file free of handles,
   *  awaits `identityJob` first. */
  refreshIdentity(): Promise<void> {
    const { session } = this.context;
    const job: Promise<void> = this.ports.probe.identify(session.filePath, session.index.eofOffset).then((identity) => {
      // A later one is on its way.
      if (session.identityJob !== job) return;
      session.identity = identity;
      session.identityJob = undefined;
    });
    session.identityJob = job;
    return job;
  }

  /** Gives back every handle on the file, right before a temporary file is
   *  renamed over it; reads wait until `reacquire`. Returns the search to
   *  run again on the new content. */
  async release(): Promise<SearchJob | undefined> {
    const { session } = this.context;
    session.gate.close();
    if (session.identityJob) await session.identityJob;
    const again = await this.stopSearch();
    // A Ctrl+D search answers that it found nothing: it can be asked again.
    const reads = [session.find, ...session.hitReads];
    for (const read of reads) read?.abort.abort();
    await Promise.all(reads.map((read) => read?.done));
    await session.closeReader();
    return again;
  }

  /** Once the index matches the file again. The search shown, cut short or
   *  done, runs again on the new content under the same request id: the
   *  webview sees it finish and keeps its place. */
  async reacquire(again?: SearchJob): Promise<void> {
    const { session } = this.context;
    try {
      if (!session.disposed && !session.reader) await session.openReader();
    } catch {
      // The file is gone: nothing can be read anymore.
    }
    void this.refreshIdentity();
    session.gate.open();
    this.runAgain(again);
  }

  /** The file changed in place: the search shown counts it again. */
  async searchAgain(): Promise<void> {
    this.runAgain(await this.stopSearch());
  }

  /** The search shown, stopped if it still runs; none once the webview
   *  dropped it. */
  private async stopSearch(): Promise<SearchJob | undefined> {
    const job = this.context.session.search;
    if (!job || !job.started || job.abort.aborted) return undefined;
    if (!job.finished) {
      job.abort.abort();
      await job.done;
    }
    return job;
  }

  private runAgain(job?: SearchJob): void {
    const { session } = this.context;
    if (job && !session.disposed && session.search === job) this.search.start(job.query, job.requestId);
  }

  /** Rebuilds the index from what the file holds now. */
  async reloadIndex(): Promise<void> {
    const { session } = this.context;
    const again = await this.release();
    session.rev++;
    try {
      await this.buildIndex();
      session.lineEpoch++;
      session.hitCounts = undefined;
    } finally {
      await this.reacquire(again);
    }
  }
}

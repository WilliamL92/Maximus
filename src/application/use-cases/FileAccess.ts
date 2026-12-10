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

  /** (Re)builds the index, and records which state of the file it describes. */
  async buildIndex(onProgress?: (progress: IndexProgress) => void): Promise<void> {
    const { session, settings } = this.context;
    const gate = new PermilleGate();
    const report =
      onProgress &&
      ((progress: IndexProgress) => {
        if (gate.pass(progress.bytesRead, progress.totalBytes)) onProgress(progress);
      });
    const options = { workers: settings.searchWorkers(), abort: session.lifetime };
    await this.ports.indexBuilder.build(session.filePath, session.index, options, report);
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
   *  renamed over it; reads wait until `reacquire`. Returns the search it
   *  cut short, if any. */
  async release(): Promise<SearchJob | undefined> {
    const { session } = this.context;
    session.gate.close();
    if (session.identityJob) await session.identityJob;
    const job = session.search;
    let interrupted: SearchJob | undefined;
    if (job && job.started && !job.finished) {
      interrupted = job;
      job.abort.abort();
      await job.done;
    }
    // A Ctrl+D search answers that it found nothing: it can be asked again.
    const find = session.find;
    find?.abort.abort();
    await find?.done;
    await session.closeReader();
    return interrupted;
  }

  /** Once the index matches the file again. A search cut short by the
   *  rename starts over on the new content, under the same request id:
   *  the webview just sees it finish. */
  async reacquire(resume?: SearchJob): Promise<void> {
    const { session } = this.context;
    try {
      if (!session.disposed && !session.reader) await session.openReader();
    } catch {
      // The file is gone: nothing can be read anymore.
    }
    void this.refreshIdentity();
    session.gate.open();
    if (resume && !session.disposed && session.search === resume) this.search.start(resume.query, resume.requestId);
  }

  /** Rebuilds the index from what the file holds now. */
  async reloadIndex(): Promise<void> {
    const { session } = this.context;
    const interrupted = await this.release();
    session.rev++;
    try {
      await this.buildIndex();
      session.lineEpoch++;
      session.hits = undefined;
    } finally {
      await this.reacquire(interrupted);
    }
  }
}

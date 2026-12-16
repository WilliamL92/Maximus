import { AbortFlag, isAbortError, unlessAborted } from "../../domain/cancel/AbortFlag";
import { HitCounts } from "../../domain/search/HitCounts";
import { navigateHits } from "../../domain/search/hit-navigation";
import { HitView } from "../../protocol/HostEvent";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { FoundMatch } from "../ports/MatchFinder";
import { HitPick, SearchedFile, SearchEngine } from "../ports/SearchEngine";
import { FileRead } from "../state/DocumentSession";
import { EditorContext } from "./EditorContext";

/** Hits one answer holds at most: a webview only shows its lines' hits. */
const maxHitsPerAnswer = 50_000;

export interface LineSpan {
  lineFrom: number;
  lineTo: number;
}

interface Found {
  counts: HitCounts;
  query: SearchQuery;
}

const ignore = (): void => undefined;

function viewOf(hit: FoundMatch, index: number): HitView {
  return { line: hit.line, column: hit.col, length: hit.length, index };
}

/** Answers the webview's questions about the last search's hits: the
 *  counts tell which blocks of the index hold the hits wanted, and a worker
 *  reads only those again. A question stops the one of its kind before it;
 *  one asked while the search runs waits for its end. */
export class QueryHits {
  private readonly latest = new Map<"range" | "nav", FileRead>();

  constructor(
    private readonly context: EditorContext,
    private readonly engine: SearchEngine,
  ) {}

  /** Hits on the lines the webview shows; none for a span it got wrong. */
  range(requestId: number, span: LineSpan | null): Promise<void> {
    const { session } = this.context;
    if (!span) {
      session.post({ type: "hitsRange", requestId, hits: [] });
      return Promise.resolve();
    }
    return this.ask("range", async (abort) => {
      const hits = await this.hitsOn(span, abort);
      if (!abort.aborted) session.post({ type: "hitsRange", requestId, lineFrom: span.lineFrom, lineTo: span.lineTo, hits });
    });
  }

  navigate(requestId: number, direction: unknown, current: number): Promise<void> {
    return this.ask("nav", async (abort) => {
      const found = await this.found(abort);
      const total = found ? found.counts.total : 0;
      const hit = found && total > 0 ? await this.hitAt(found, navigateHits(total, direction, current), abort) : null;
      if (!abort.aborted) this.context.session.post({ type: "hitNav", requestId, hit, total });
    });
  }

  private async hitsOn(span: LineSpan, abort: AbortFlag): Promise<HitView[]> {
    const found = await this.found(abort);
    const { index } = this.context.session;
    const blocks = found?.counts.within(index.anchorIndexForLine(span.lineFrom), index.anchorIndexForLine(span.lineTo));
    if (!found || !blocks) return [];
    const from = { line: span.lineFrom, col: 0 };
    const pick: HitPick = { blocks, from, skip: 0, max: maxHitsPerAnswer, untilLine: span.lineTo + 1 };
    const picked = await this.engine.pick(this.file(), found.query, pick, abort);
    const first = found.counts.before(blocks.first) + picked.before;
    return picked.hits.map((hit, k) => viewOf(hit, first + k));
  }

  private async hitAt({ counts, query }: Found, rank: number, abort: AbortFlag): Promise<HitView | null> {
    const block = counts.blockOf(rank);
    const from = { line: this.context.session.index.anchorLines[block], col: 0 };
    const pick: HitPick = { blocks: { first: block, last: block }, from, skip: rank - counts.before(block), max: 1, untilLine: Infinity };
    const [hit] = (await this.engine.pick(this.file(), query, pick, abort)).hits;
    return hit ? viewOf(hit, rank) : null;
  }

  /** The last search's counts, once it is done and the file can be read;
   *  none when they describe an older index. */
  private async found(abort: AbortFlag): Promise<Found | undefined> {
    const { session } = this.context;
    for (;;) {
      const job = session.search;
      if (!session.hitCounts && job && !job.finished && !job.abort.aborted) await unlessAborted(job.done, abort);
      else if (session.gate.closed) await unlessAborted(session.gate.passed(), abort);
      else break;
      if (abort.aborted) return undefined;
    }
    const { hitCounts, search, index } = session;
    return hitCounts && search && hitCounts.generation === index.generation ? { counts: hitCounts, query: search.query } : undefined;
  }

  private file(): SearchedFile {
    const { session } = this.context;
    return { path: session.filePath, index: session.index };
  }

  /** A rename stops the question and waits for its workers; an answer that
   *  is no longer awaited is not sent. */
  private ask(kind: "range" | "nav", answer: (abort: AbortFlag) => Promise<void>): Promise<void> {
    const { session } = this.context;
    this.latest.get(kind)?.abort.abort();
    const read: FileRead = { abort: new AbortFlag(), done: Promise.resolve() };
    this.latest.set(kind, read);
    session.hitReads.add(read);
    const answered = answer(read.abort).finally(() => {
      session.hitReads.delete(read);
      if (this.latest.get(kind) === read) this.latest.delete(kind);
    });
    read.done = answered.then(ignore, ignore);
    return answered.catch((error: unknown) => {
      if (!read.abort.aborted && !isAbortError(error)) throw error;
    });
  }
}

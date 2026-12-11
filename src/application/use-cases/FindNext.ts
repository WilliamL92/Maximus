import { AbortFlag, isAbortError } from "../../domain/cancel/AbortFlag";
import { PartialLineError } from "../../domain/errors/MaximusError";
import { origToVirtual, virtualToOrig } from "../../domain/overlay/virtual-lines";
import { LiteralRule, matchesAt } from "../../protocol/literal-match";
import { FoundMatch, LiteralSearch, MatchFinder, TextPoint } from "../ports/MatchFinder";
import { FindJob } from "../state/DocumentSession";
import { describe, EditorContext } from "./EditorContext";
import { OriginalLines } from "./OriginalLines";

/** A `findNext` as the router checked it, in the numbers the webview shows. */
export interface FindNextRequest extends LiteralSearch {
  from: TextPoint;
  until: TextPoint;
}

interface Asked {
  request: FindNextRequest;
  requestId: number;
  /** The edits received before the request: the answer must reflect them. */
  edits: Promise<void>;
}

type Span = { from: TextPoint; until: TextPoint | null };

/** A hit is a match where the webview shows it, or the search resumes at a
 *  point past it. */
type Verdict = { match: FoundMatch } | { resume: TextPoint };

const fileStart: TextPoint = { line: 0, col: 0 };

function isBefore(a: TextPoint, b: TextPoint): boolean {
  return a.line < b.line || (a.line === b.line && a.col < b.col);
}

/** Settles with `promise`, or at once on abort: a save stops this search
 *  and waits for it, so it must never wait for what the save holds up. */
function unlessAborted(promise: Promise<void>, abort: AbortFlag): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = abort.onAbort(resolve);
    const settle = (): void => {
      unsubscribe();
      resolve();
    };
    promise.then(settle, settle);
  });
}

/** Ctrl+D past the lines the webview holds. Workers search the file on
 *  disk; each hit is then checked on its line as edited, so a line changed
 *  or deleted since the last save never yields a match that is not there.
 *  One search at a time: a new one stops the one before, and starts once
 *  its workers are gone. */
export class FindNext {
  constructor(
    private readonly context: EditorContext,
    private readonly finder: MatchFinder,
    private readonly lines: OriginalLines,
  ) {}

  start(request: FindNextRequest, requestId: number): void {
    const { session } = this.context;
    const previous = session.find;
    previous?.abort.abort();
    const job: FindJob = { abort: new AbortFlag(), done: Promise.resolve() };
    session.find = job;
    const asked = { request, requestId, edits: session.queue.editsApplied };
    job.done = (previous ? previous.done : Promise.resolve()).then(() => this.run(asked, job));
  }

  cancel(): void {
    this.context.session.find?.abort.abort();
  }

  /** Always answers, with no match once stopped, unless a newer search
   *  took its place: that one answers. Never rejects. */
  private async run(asked: Asked, job: FindJob): Promise<void> {
    const { session, translator } = this.context;
    const { abort } = job;
    let match: FoundMatch | null = null;
    try {
      await unlessAborted(asked.edits, abort);
      // The file is never opened while it is replaced on disk.
      await unlessAborted(session.gate.passed(), abort);
      if (!abort.aborted && !session.disposed) match = await this.search(asked.request, abort);
    } catch (error) {
      if (!abort.aborted && !isAbortError(error)) session.post({ type: "error", message: translator.t("Search failed: {0}", describe(this.context, error)) });
    }
    if (session.find === job && !session.disposed) session.post({ type: "nextMatch", requestId: asked.requestId, match: abort.aborted ? null : match });
  }

  private async search(request: FindNextRequest, abort: AbortFlag): Promise<FoundMatch | null> {
    const { from, until } = request;
    if (isBefore(from, until)) return this.scan(request, { from, until }, abort);
    // Past the end of the file, then back from its start.
    const beforeEnd = await this.scan(request, { from, until: null }, abort);
    return beforeEnd ?? this.scan(request, { from: fileStart, until }, abort);
  }

  /** The first match in the span, as edited: a hit on a line whose text
   *  changed is passed over, and the search goes on after it. */
  private async scan(request: FindNextRequest, span: Span, abort: AbortFlag): Promise<FoundMatch | null> {
    const { session, settings } = this.context;
    const file = { path: session.filePath, index: session.index };
    const { query, caseSensitive, wholeWord } = request;
    const search = { query, caseSensitive, wholeWord, workers: settings.searchWorkers() };
    const rule = { needle: query, caseSensitive, wholeWord };
    const until = span.until && this.original(span.until);
    for (let from = this.original(span.from); !abort.aborted; ) {
      const hit = await this.finder.findFirst(file, search, { from, until }, abort);
      if (!hit) return null;
      const verdict = await this.check(hit, rule);
      if ("match" in verdict) return verdict.match;
      from = verdict.resume;
    }
    return null;
  }

  /** Where a point of the virtual file lies on disk; on an added line, at
   *  the start of the original line after it. */
  private original(point: TextPoint): TextPoint {
    const { session } = this.context;
    const position = virtualToOrig(session.overlay, point.line, session.originalTotal());
    if (!position) return { line: session.originalTotal(), col: 0 };
    return { line: position.origLine, col: position.insertOffset === -1 ? point.col : 0 };
  }

  /** The hit where the webview shows it. A line edited away from the match
   *  may match further on; a deleted line, or one too long to be shown
   *  whole, never does: the search resumes past it, and past the deleted
   *  lines that follow, in one step rather than one per hit. */
  private async check(hit: FoundMatch, rule: LiteralRule): Promise<Verdict> {
    const { overlay } = this.context.session;
    let onDisk: string | undefined;
    try {
      if (overlay.patchOf(hit.line) === undefined) onDisk = await this.lines.strict(hit.line);
    } catch (error) {
      if (error instanceof PartialLineError) return { resume: { line: hit.line + 1, col: 0 } };
      throw error;
    }
    // No I/O from here on: the overlay is read in one consistent state.
    const line = origToVirtual(overlay, hit.line);
    if (line === null) return { resume: { line: overlay.deletions.endAt(overlay.deletions.lowerBound(hit.line)), col: 0 } };
    const text = overlay.patchOf(hit.line) ?? onDisk;
    if (text === undefined || !matchesAt(text, rule, hit.col)) return { resume: { line: hit.line, col: hit.col + 1 } };
    return { match: { line, col: hit.col, length: rule.needle.length } };
  }
}

import { stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { FoundMatch, LiteralSearch, MatchFinder, TextPoint } from "../../application/ports/MatchFinder";
import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { lineMarksWithin } from "../../domain/index/line-marks";
import { LineRange, splitByAnchors, workerCount } from "../../domain/index/worker-plan";
import { runWorkers, WorkerControl } from "./run-workers";
import { SearchJob, SearchWorkerMessage } from "./worker-jobs";

type Search = LiteralSearch & { workers: number };

/** What one worker reads before the others start: they take longer to
 *  start than it takes to read this much, and a match is most often near. */
const nearBytes = 16 * 1024 * 1024;

function isBefore(a: TextPoint, b: TextPoint): boolean {
  return a.line < b.line || (a.line === b.line && a.col < b.col);
}

/** The first anchor past `line`'s: a match that starts on `line` ends before it. */
function endAfter(index: SparseLineIndex, line: number, eof: number): number {
  const next = index.anchorIndexForLine(line) + 1;
  return next < index.anchorOffsets.length ? Math.min(eof, index.anchorOffsets[next]) : eof;
}

/** The ranges to read, stage by stage: up to `nearBytes` with one worker,
 *  then the rest shared as a whole search shares the file. */
function stagesOf(index: SparseLineIndex, first: number, end: number, workers: number): LineRange[][] {
  const start = index.anchorOffsets[first];
  const cores = Math.max(1, availableParallelism());
  const cut = index.anchorIndexForOffset(start + nearBytes);
  if (cut <= first || index.anchorOffsets[cut] >= end) return [splitByAnchors(index, end, workerCount(end - start, workers, cores), first)];
  const middle = index.anchorOffsets[cut];
  return [splitByAnchors(index, middle, 1, first), splitByAnchors(index, end, workerCount(end - middle, workers, cores), cut)];
}

function jobsFor(file: { path: string; index: SparseLineIndex }, search: Search, ranges: readonly LineRange[], from: TextPoint): SearchJob[] {
  const needle = Buffer.from(search.query, "utf8");
  return ranges.map(({ startByte, endByte, startLine, endLine }, workerId) => ({
    filePath: file.path,
    startByte,
    endByte,
    startLine,
    marks: lineMarksWithin(file.index, { startByte, endByte }),
    workerId,
    needle,
    caseInsensitive: !search.caseSensitive,
    wholeWord: search.wholeWord,
    isRegex: false,
    wideLines: endLine > 0xffffffff,
    first: from,
  }));
}

/** Each range's first hit: undefined while its worker runs, null once it
 *  is done without one. The answer is the first hit of the earliest range
 *  that has one, known once every range before it is done; the workers
 *  still reading past it are stopped then. */
class EarliestHit {
  found: FoundMatch | null = null;
  private readonly firsts: Array<FoundMatch | null | undefined>;

  constructor(count: number) {
    this.firsts = new Array<FoundMatch | null | undefined>(count).fill(undefined);
  }

  onMessage(message: SearchWorkerMessage, i: number, control: WorkerControl): void {
    if (this.found) return;
    if (message.type === "hits" && message.count > 0) {
      this.firsts[i] ??= { line: message.lines[0], col: message.cols[0], length: message.lens[0] };
      this.settle(control);
    } else if (message.type === "done") {
      this.firsts[i] ??= null;
      control.resolve();
      this.settle(control);
    } else if (message.type === "error") control.reject(new Error(`Worker #${i}: ${message.message}`));
  }

  private settle(control: WorkerControl): void {
    for (const first of this.firsts) {
      if (first === undefined) return;
      if (first === null) continue;
      this.found = first;
      control.stopAll();
      return;
    }
  }
}

/** The search workers in their first hit mode, on ranges of index anchors
 *  as for a search: each skips the hits before `from` and stops at its
 *  first one, so a near match costs little and a far one is found at the
 *  speed of a whole search. */
export class WorkerMatchFinder implements MatchFinder {
  constructor(private readonly script = join(__dirname, "search-worker.js")) {}

  async findFirst(file: { path: string; index: SparseLineIndex }, search: Search, span: { from: TextPoint; until: TextPoint | null }, abort: AbortFlag): Promise<FoundMatch | null> {
    const { index } = file;
    if (!search.query || span.from.line >= index.totalLines) return null;
    const { size } = await stat(file.path);
    if (abort.aborted) throw new AbortError();
    // Never past what the index describes: the file may have grown since.
    const eof = index.eofOffset > 0 ? Math.min(size, index.eofOffset) : size;
    const first = index.anchorIndexForLine(span.from.line);
    const end = span.until ? endAfter(index, span.until.line, eof) : eof;
    if (end <= index.anchorOffsets[first]) return null;
    for (const ranges of stagesOf(index, first, end, search.workers)) {
      if (abort.aborted) throw new AbortError();
      const earliest = new EarliestHit(ranges.length);
      const jobs = jobsFor(file, search, ranges, span.from);
      await runWorkers<SearchJob, SearchWorkerMessage>(this.script, jobs, (message, i, control) => earliest.onMessage(message, i, control), abort);
      const { found } = earliest;
      if (found) return !span.until || isBefore(found, span.until) ? found : null;
    }
    return null;
  }
}

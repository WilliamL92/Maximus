import { AbortError, AbortFlag, unlessAborted } from "../../domain/cancel/AbortFlag";
import { HitCounts } from "../../domain/search/HitCounts";
import { findLiteral } from "../../protocol/literal-match";
import { SearchQuery } from "../../protocol/WebviewRequest";
import { FoundMatch } from "../ports/MatchFinder";
import { HitPick, PickedHits, SearchedFile, SearchEngine, SearchListener } from "../ports/SearchEngine";
import { MemoryFile } from "./fakes";

function matchesIn(lines: readonly string[], query: SearchQuery): FoundMatch[] {
  const rule = { needle: query.query, caseSensitive: query.caseSensitive, wholeWord: query.wholeWord };
  const found: FoundMatch[] = [];
  lines.forEach((text, line) => {
    for (let col = findLiteral(text, rule, 0); col !== -1 && query.query; col = findLiteral(text, rule, col + query.query.length)) {
      found.push({ line, col, length: query.query.length });
    }
  });
  return found;
}

/** Counts and picks the literal matches of the file on disk as the workers
 *  do it, block by block of the index; `run` decides how a count goes
 *  before it ends, and `hold` keeps every pick waiting until it is stopped. */
export class FakeSearchEngine implements SearchEngine {
  readonly queries: Array<SearchQuery & { workers: number }> = [];
  readonly picks: HitPick[] = [];
  run?: (listener: SearchListener, abort: AbortFlag) => Promise<void>;
  hold?: Promise<void>;
  failure?: Error;

  constructor(private readonly file: MemoryFile) {}

  async count(target: SearchedFile, query: SearchQuery & { workers: number }, listener: SearchListener, abort: AbortFlag): Promise<HitCounts> {
    this.queries.push(query);
    const { index } = target;
    const generation = index.generation;
    if (this.run) await this.run(listener, abort);
    const blocks = new Float64Array(index.anchorLines.length);
    for (const hit of matchesIn(this.file.lines, query)) blocks[index.anchorIndexForLine(hit.line)]++;
    return new HitCounts(blocks, generation);
  }

  async pick({ index }: SearchedFile, query: SearchQuery, pick: HitPick, abort: AbortFlag): Promise<PickedHits> {
    this.picks.push(pick);
    if (this.hold) await unlessAborted(this.hold, abort);
    if (abort.aborted) throw new AbortError();
    if (this.failure) throw this.failure;
    const { blocks, from, max, untilLine } = pick;
    const inBlocks = matchesIn(this.file.lines, query).filter((hit) => {
      const block = index.anchorIndexForLine(hit.line);
      return block >= blocks.first && block <= blocks.last && hit.line < untilLine;
    });
    const passed = inBlocks.filter((hit) => hit.line < from.line || (hit.line === from.line && hit.col < from.col)).length + pick.skip;
    return { before: Math.min(passed, inBlocks.length), hits: inBlocks.slice(passed, passed + max) };
  }
}

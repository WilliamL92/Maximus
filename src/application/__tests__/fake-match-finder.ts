import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { findLiteral } from "../../protocol/literal-match";
import { FoundMatch, LiteralSearch, MatchFinder, TextPoint } from "../ports/MatchFinder";
import { MemoryFile } from "./fakes";

type Span = { from: TextPoint; until: TextPoint | null };

/** The file on disk searched as the workers do it: the first match at or
 *  after `from`, kept when it starts before `until`. */
export class FakeMatchFinder implements MatchFinder {
  readonly spans: Span[] = [];
  /** Holds every search until it settles or the search is stopped, as
   *  stopping the workers ends their wait. */
  hold?: Promise<void>;
  failure?: Error;

  constructor(private readonly file: MemoryFile) {}

  async findFirst(_file: unknown, search: LiteralSearch, span: Span, abort: AbortFlag): Promise<FoundMatch | null> {
    this.spans.push(span);
    if (this.hold) await Promise.race([this.hold, new Promise<void>((resolve) => abort.onAbort(resolve))]);
    if (abort.aborted) throw new AbortError();
    if (this.failure) throw this.failure;
    const rule = { needle: search.query, caseSensitive: search.caseSensitive, wholeWord: search.wholeWord };
    const { lines } = this.file;
    for (let line = span.from.line; line < lines.length; line++) {
      const col = findLiteral(lines[line], rule, line === span.from.line ? span.from.col : 0);
      if (col === -1) continue;
      const before = !span.until || line < span.until.line || (line === span.until.line && col < span.until.col);
      return before ? { line, col, length: search.query.length } : null;
    }
    return null;
  }
}

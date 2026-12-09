import { SearchQuery } from "../../protocol/WebviewRequest";

/** The query is a regular expression the engine rejects. */
export class InvalidRegexError extends Error {
  constructor(readonly detail: string) {
    super(`Invalid regex: ${detail}`);
  }
}

/** The global regular expression Replace All rewrites lines with, or null
 *  when there is nothing to match. A literal query is escaped first. */
export function buildMatcher(query: SearchQuery): RegExp | null {
  if (!query.query) return null;
  let source = query.isRegex ? query.query : query.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (query.wholeWord) source = `\\b(?:${source})\\b`;
  try {
    return new RegExp(source, query.caseSensitive ? "g" : "gi");
  } catch {
    return null;
  }
}

/** Source and flags the search workers compile a regex query with; throws
 *  `InvalidRegexError` up front rather than in every worker. */
export function workerRegex(query: SearchQuery): { source: string; flags: string } {
  const source = query.wholeWord ? `\\b(?:${query.query})\\b` : query.query;
  const flags = query.caseSensitive ? "g" : "gi";
  try {
    new RegExp(source, flags);
  } catch (error) {
    throw new InvalidRegexError(error instanceof Error ? error.message : String(error));
  }
  return { source, flags };
}

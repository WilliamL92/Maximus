import { SearchQuery } from "../../protocol/WebviewRequest";

/** The query is a regular expression the engine rejects. */
export class InvalidRegexError extends Error {
  constructor(readonly detail: string) {
    super(`Invalid regex: ${detail}`);
  }
}

/** The regular expression Replace All rewrites lines with; null when there
 *  is nothing to match. Compiled here only to be checked, never run: user
 *  patterns run in workers. */
export function replaceMatcher(query: SearchQuery): { source: string; flags: string } | null {
  if (!query.query) return null;
  let source = query.isRegex ? query.query : query.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (query.wholeWord) source = `\\b(?:${source})\\b`;
  const flags = query.caseSensitive ? "g" : "gi";
  compiles(source, flags);
  return { source, flags };
}

function compiles(source: string, flags: string): void {
  try {
    new RegExp(source, flags);
  } catch (error) {
    throw new InvalidRegexError(error instanceof Error ? error.message : String(error));
  }
}

/** Source and flags the search workers compile a regex query with; throws
 *  `InvalidRegexError` up front rather than in every worker. */
export function workerRegex(query: SearchQuery): { source: string; flags: string } {
  const source = query.wholeWord ? `\\b(?:${query.query})\\b` : query.query;
  const flags = query.caseSensitive ? "g" : "gi";
  compiles(source, flags);
  return { source, flags };
}

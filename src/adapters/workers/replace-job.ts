import { hasNonAscii, isWordByte } from "../bytes/ascii-bytes";
import { replacementTemplate } from "../../domain/search/replace-line";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { ReplaceJob } from "./worker-jobs";

/** The fast byte engine runs only when it gives exactly what RegExp would. */
function literalApplies(query: ReplaceQuery, needle: Buffer): boolean {
  if (query.isRegex) return false;
  // A lone surrogate does not survive UTF-8; terminators are no part of a
  // line; non ASCII case needs Unicode folding; \b needs word bytes at ends.
  if (needle.toString("utf8") !== query.query) return false;
  if (needle.includes(0x0a) || needle.includes(0x0d)) return false;
  if (!query.caseSensitive && hasNonAscii(needle)) return false;
  return !query.wholeWord || (isWordByte(needle[0]) && isWordByte(needle[needle.length - 1]));
}

/** The engine part of a Replace All job. */
export function replaceEngineOf(query: ReplaceQuery, matcher: { source: string; flags: string }): Pick<ReplaceJob, "literal" | "regex"> {
  const needle = Buffer.from(query.query, "utf8");
  if (literalApplies(query, needle)) {
    const replacement = Buffer.from(query.replacement, "utf8");
    return { literal: { needle, replacement, caseInsensitive: !query.caseSensitive, wholeWord: query.wholeWord } };
  }
  return { regex: { ...matcher, template: replacementTemplate(query.replacement, query.isRegex) } };
}

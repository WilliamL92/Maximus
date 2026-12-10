import { findLiteral, LiteralRule } from "../../protocol/literal-match";
import { LineCache } from "./LineCache";
import { comparePositions, TextPosition } from "./TextPosition";

export type NextMatch =
  | { readonly kind: "found"; readonly line: number; readonly col: number }
  /** A line on the way is not cached: the host searches on from `from`. */
  | { readonly kind: "ask"; readonly from: TextPosition }
  | { readonly kind: "none" };

const fileStart: TextPosition = { line: 0, col: 0 };

/** The first match of `rule` from `from` on, past the end of the file and
 *  back from its start, that begins before `until`: what Ctrl+D adds. Only
 *  cached lines are read, up to the first one that is not. */
export function nextMatch(lines: LineCache, rule: LiteralRule, from: TextPosition, until: TextPosition): NextMatch {
  const wraps = comparePositions(until, from) <= 0;
  const first = scan(lines, rule, from, wraps ? { line: lines.totalLines, col: 0 } : until);
  if (first.kind !== "none" || !wraps) return first;
  return scan(lines, rule, fileStart, until);
}

function scan(lines: LineCache, rule: LiteralRule, from: TextPosition, until: TextPosition): NextMatch {
  const last = Math.min(until.line, lines.totalLines - 1);
  for (let line = from.line; line <= last; line++) {
    const start = line === from.line ? from.col : 0;
    const text = lines.get(line);
    if (text === undefined) return { kind: "ask", from: { line, col: start } };
    const col = findLiteral(text, rule, start, line === until.line ? until.col : text.length);
    if (col !== -1) return { kind: "found", line, col };
  }
  return { kind: "none" };
}

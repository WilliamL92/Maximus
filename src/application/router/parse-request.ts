import { CopySpan } from "../../protocol/clipboard";
import { maxQueryLength, ReplaceQuery, SearchQuery } from "../../protocol/WebviewRequest";
import { CopyRequest } from "../use-cases/CopyText";
import { LineEditRequest } from "../use-cases/EditLine";
import { RangeEditRequest } from "../use-cases/EditRange";
import { FindNextRequest } from "../use-cases/FindNext";
import { LineSpan } from "../use-cases/QueryHits";

/** Bounds on what the webview may ask: a hostile or buggy message must not
 *  crash the host or make it allocate without limit. An edited line, or a
 *  range's replacement, holds 8 MiB at most. */
export const maxEditLength = 8 * 1024 * 1024;
/** The visible window and its buffer: 2 × 10 000 lines at most. */
const maxLinesPerRequest = 1 << 16;
/** One span per caret. */
const maxCopySpans = 1 << 16;

export type Message = { type: string } & Record<string, unknown>;

export function isMessage(value: unknown): value is Message {
  return typeof value === "object" && value !== null && typeof (value as Message).type === "string";
}

export function isIndex(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

export function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function isOptionalText(value: unknown, max: number): value is string | undefined {
  return value === undefined || isText(value, max);
}

export function isRequestId(value: unknown): value is number {
  return Number.isSafeInteger(value);
}

export function requestIdOf(message: Message): number | undefined {
  return isRequestId(message.requestId) ? message.requestId : undefined;
}

export function lineWindowOf(message: Message): { start: number; end: number } | null {
  const { start, end } = message;
  if (!isIndex(start) || !isIndex(end) || end < start || end - start > maxLinesPerRequest) return null;
  return { start, end };
}

/** A whole line holds no line feed. */
export function lineEditOf(message: Message): LineEditRequest | null {
  const { line, content, prev } = message;
  if (!isIndex(line) || !isText(content, maxEditLength) || content.includes("\n")) return null;
  if (!isOptionalText(prev, maxEditLength)) return null;
  return { line, content, prev };
}

export function rangeEditOf(message: Message): RangeEditRequest | null {
  const { fromLine, fromCol, toLine, toCol, replacement, expectFrom, expectTo } = message;
  if (!isIndex(fromLine) || !isIndex(toLine) || !isIndex(fromCol) || !isIndex(toCol)) return null;
  if (toLine < fromLine || (toLine === fromLine && toCol < fromCol)) return null;
  if (!isText(replacement, maxEditLength)) return null;
  if (!isOptionalText(expectFrom, maxEditLength) || !isOptionalText(expectTo, maxEditLength)) return null;
  return { range: { fromLine, fromCol, toLine, toCol }, replacement, expectFrom, expectTo };
}

export function spanOf(message: Message): LineSpan | null {
  const { lineFrom, lineTo } = message;
  return isIndex(lineFrom) && isIndex(lineTo) && lineTo >= lineFrom ? { lineFrom, lineTo } : null;
}

/** Flags keep their truthiness: the webview sends booleans. */
export function searchQueryOf(message: Message): SearchQuery | null {
  if (!isText(message.query, maxQueryLength)) return null;
  return {
    query: message.query,
    isRegex: Boolean(message.isRegex),
    caseSensitive: Boolean(message.caseSensitive),
    wholeWord: Boolean(message.wholeWord),
  };
}

/** Replacing nothing is no Replace All: an empty query is refused. */
export function replaceQueryOf(message: Message): ReplaceQuery | null {
  const query = searchQueryOf(message);
  if (!query || query.query.length === 0 || !isText(message.replacement, maxQueryLength)) return null;
  return { ...query, replacement: message.replacement };
}

/** A literal on one line: never empty, never a line feed. */
export function findNextOf(message: Message): FindNextRequest | null {
  const { query, fromLine, fromCol, untilLine, untilCol } = message;
  if (!isText(query, maxQueryLength) || query.length === 0 || query.includes("\n")) return null;
  if (!isIndex(fromLine) || !isIndex(fromCol) || !isIndex(untilLine) || !isIndex(untilCol)) return null;
  const from = { line: fromLine, col: fromCol };
  const until = { line: untilLine, col: untilCol };
  return { query, caseSensitive: Boolean(message.caseSensitive), wholeWord: Boolean(message.wholeWord), from, until };
}

/** Spans in file order, none of them backwards. */
export function copyOf(message: Message): CopyRequest | null {
  const { spans } = message;
  if (!Array.isArray(spans) || spans.length === 0 || spans.length > maxCopySpans) return null;
  const checked: CopySpan[] = [];
  for (const value of spans) {
    const span = copySpanOf(value);
    if (!span || (checked.length > 0 && isAfter(checked[checked.length - 1], span))) return null;
    checked.push(span);
  }
  return { spans: checked, wholeLines: message.wholeLines === true };
}

function copySpanOf(value: unknown): CopySpan | null {
  if (typeof value !== "object" || value === null) return null;
  const { fromLine, fromCol, toLine, toCol } = value as Record<string, unknown>;
  if (!isIndex(fromLine) || !isIndex(fromCol) || !isIndex(toLine) || !isIndex(toCol)) return null;
  if (toLine < fromLine || (toLine === fromLine && toCol < fromCol)) return null;
  return { fromLine, fromCol, toLine, toCol };
}

function isAfter(a: CopySpan, b: CopySpan): boolean {
  return a.fromLine > b.fromLine || (a.fromLine === b.fromLine && a.fromCol > b.fromCol);
}

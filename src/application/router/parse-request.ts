import { VirtualRange } from "../../domain/overlay/replace-range";
import { ReplaceQuery, SearchQuery } from "../../protocol/WebviewRequest";
import { LineSpan } from "../use-cases/QueryHits";

/** Bounds on what the webview may ask: a hostile or buggy message must not
 *  crash the host or make it allocate without limit. */
export const maxEditLength = 8 * 1024 * 1024;
export const maxQueryLength = 64 * 1024;
const maxLinesPerRequest = 1 << 20;
const minLineCeiling = 1 << 30;

export type Message = { type: string } & Record<string, unknown>;

export function isMessage(value: unknown): value is Message {
  return typeof value === "object" && value !== null && typeof (value as Message).type === "string";
}

export function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

export function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

export function isRequestId(value: unknown): value is number {
  return Number.isInteger(value);
}

/** A virtual line, at most one past the end (or below 2^30, the bound
 *  while the line count is still small). */
export function isLine(value: unknown, virtualTotal: number): value is number {
  return isIndex(value) && value < Math.max(virtualTotal + 1, minLineCeiling);
}

export function lineWindowOf(message: Message): { start: number; end: number } | null {
  const { start, end } = message;
  if (!isIndex(start) || !isIndex(end) || end < start || end - start > maxLinesPerRequest) return null;
  return { start, end };
}

export function rangeOf(message: Message, virtualTotal: number): VirtualRange | null {
  const { fromLine, fromCol, toLine, toCol } = message;
  if (!isLine(fromLine, virtualTotal) || !isLine(toLine, virtualTotal)) return null;
  if (!isIndex(fromCol) || !isIndex(toCol)) return null;
  if (toLine < fromLine || (toLine === fromLine && toCol < fromCol)) return null;
  return { fromLine, fromCol, toLine, toCol };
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

export function replaceQueryOf(message: Message): ReplaceQuery | null {
  const query = searchQueryOf(message);
  if (!query || !isText(message.replacement, maxQueryLength)) return null;
  return { ...query, replacement: message.replacement };
}

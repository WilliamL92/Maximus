import { CopySpan } from "./clipboard";

/** Past it the host drops the request unanswered: Ctrl+D never sends one. */
export const maxQueryLength = 64 * 1024;

/** What the search bar sends: the query and its three toggles. */
export interface SearchQuery {
  query: string;
  isRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface ReplaceQuery extends SearchQuery {
  replacement: string;
}

export type HitDirection = "first" | "last" | "next" | "prev" | "index";

/** A message the webview posts to the extension host. The host trusts none of
 *  its fields: each one is validated where it is dispatched. An edit carries
 *  the revision it was computed against: the host applies only an edit of
 *  its current revision. */
export type WebviewRequest =
  | { type: "webviewReady" }
  | { type: "requestLines"; start: number; end: number; requestId: number }
  | { type: "edit"; line: number; content: string; prev: string; rev: number }
  | {
      type: "editRange";
      fromLine: number;
      fromCol: number;
      toLine: number;
      toCol: number;
      replacement: string;
      requestId: number;
      rev: number;
      /** What the webview had on the first and last lines of the range;
       *  absent when it did not have them. The host checks them. */
      expectFrom?: string;
      expectTo?: string;
    }
  | ({ type: "search"; requestId: number } & SearchQuery)
  | { type: "queryHitsRange"; requestId: number; lineFrom: number; lineTo: number }
  | { type: "queryHitNav"; requestId: number; direction: HitDirection; currentIndex: number }
  | { type: "cancelSearch" }
  | {
      /** Ctrl+D: the first match from `from` on, wrapping, before `until`. */
      type: "findNext";
      requestId: number;
      query: string;
      caseSensitive: boolean;
      wholeWord: boolean;
      fromLine: number;
      fromCol: number;
      untilLine: number;
      untilCol: number;
    }
  | { type: "cancelFindNext" }
  | {
      /** A copy of lines the webview does not hold: the host reads them,
       *  edits applied, and writes the clipboard itself. */
      type: "copy";
      requestId: number;
      rev: number;
      spans: CopySpan[];
      /** Each span a whole line, followed by a line feed. */
      wholeLines: boolean;
    }
  | ({ type: "confirmReplaceAll" } & ReplaceQuery)
  | ({ type: "replaceAll" } & ReplaceQuery)
  | { type: "save" };

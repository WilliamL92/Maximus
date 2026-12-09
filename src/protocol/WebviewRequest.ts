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
 *  its fields: each one is validated where it is dispatched. */
export type WebviewRequest =
  | { type: "webviewReady" }
  | { type: "requestLines"; start: number; end: number; requestId: number }
  | { type: "edit"; line: number; content: string }
  | {
      type: "editRange";
      fromLine: number;
      fromCol: number;
      toLine: number;
      toCol: number;
      replacement: string;
      requestId: number;
    }
  | ({ type: "search"; requestId: number } & SearchQuery)
  | { type: "queryHitsRange"; requestId: number; lineFrom: number; lineTo: number }
  | { type: "queryHitNav"; requestId: number; direction: HitDirection; currentIndex: number }
  | { type: "cancelSearch" }
  | ({ type: "confirmReplaceAll" } & ReplaceQuery)
  | ({ type: "replaceAll" } & ReplaceQuery)
  | { type: "save" };

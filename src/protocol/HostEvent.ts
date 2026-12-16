import { CopyOutcome } from "./clipboard";

/** One search hit as the webview sees it; `index` is its rank in the file. */
export interface HitView {
  line: number;
  column: number;
  length: number;
  index: number;
}

/** The document's revision, and how many webview edits the host handled
 *  when it wrote the message: fewer than the webview sent means edits of
 *  its own were still on their way, and its view is ahead of the message. */
interface Revision {
  rev: number;
  seen: number;
}

/** A message the extension host posts to the webview. */
export type HostEvent =
  | { type: "indexing"; state: "start" }
  | { type: "indexing"; state: "progress"; bytesRead: number; totalBytes: number; linesIndexed: number }
  /** The index was not built to the end: its bar goes. */
  | { type: "indexing"; state: "stopped" }
  | ({ type: "ready"; totalLines: number; totalBytes: number; fileName: string; language: string } & Revision)
  | { type: "error"; message: string }
  | { type: "lines"; requestId: number; start: number; lines: string[]; totalLines: number }
  | ({ type: "invalidate"; line: number } & Revision)
  | { type: "dirty"; dirty: boolean }
  | ({
      type: "editRangeApplied";
      /** The `editRange` this answers; none for a change made here. */
      requestId?: number;
      /** Not applied, or taken back: the view reloads. */
      undone: boolean;
      /** A change the webview did not make: the view reloads. */
      resync?: boolean;
      totalLines: number;
      caretLine?: number;
      caretCol?: number;
      fromLine?: number;
    } & Revision)
  | { type: "searchCount"; requestId: number; count: number }
  | { type: "searchProgress"; requestId: number; bytesRead: number; totalBytes: number }
  | { type: "searchDone"; requestId: number; totalHits: number }
  | { type: "hitsRange"; requestId: number; lineFrom?: number; lineTo?: number; hits: HitView[] }
  | { type: "hitNav"; requestId: number; hit: HitView | null; total: number }
  /** The answer to `findNext`; null when there is no other match. */
  | { type: "nextMatch"; requestId: number; match: { line: number; col: number; length: number } | null }
  | { type: "copied"; requestId: number; outcome: CopyOutcome }
  | { type: "replaceCancelled" }
  | { type: "replaceProgress"; bytesProcessed: number; totalBytes: number; replacements: number }
  | ({ type: "replaceDone"; replacements: number; totalLines: number; totalBytes: number } & Revision)
  | { type: "replaceError"; message: string }
  | { type: "saveStart"; totalBytes: number }
  | { type: "saveProgress"; bytesProcessed: number; totalBytes: number }
  | { type: "saveStage"; stage: "reindex" }
  | ({ type: "saved"; totalLines: number; totalBytes: number } & Revision)
  | { type: "saveError"; message: string }
  /** Ctrl+G reached VS Code (`maximus.goToLine`): the Go to Line bar opens. */
  | { type: "openGoto" };

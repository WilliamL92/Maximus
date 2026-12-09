/** One search hit as the webview sees it; `index` is its rank in the file. */
export interface HitView {
  line: number;
  column: number;
  length: number;
  index: number;
}

/** A message the extension host posts to the webview. */
export type HostEvent =
  | { type: "indexing"; state: "start" }
  | { type: "indexing"; state: "progress"; bytesRead: number; totalBytes: number; linesIndexed: number }
  | { type: "ready"; totalLines: number; totalBytes: number; fileName: string; language: string }
  | { type: "error"; message: string }
  | { type: "lines"; requestId: number; start: number; lines: string[] }
  | { type: "invalidate"; line: number }
  | { type: "dirty"; dirty: boolean }
  | {
      type: "editRangeApplied";
      requestId: number;
      undone: boolean;
      totalLines: number;
      caretLine?: number;
      caretCol?: number;
      fromLine?: number;
    }
  | { type: "searchCount"; requestId: number; count: number }
  | { type: "searchProgress"; requestId: number; bytesRead: number; totalBytes: number }
  | { type: "searchDone"; requestId: number; totalHits: number }
  | { type: "hitsRange"; requestId: number; lineFrom?: number; lineTo?: number; hits: HitView[] }
  | { type: "hitNav"; requestId: number; hit: HitView | null; total: number }
  | { type: "replaceCancelled" }
  | { type: "replaceProgress"; bytesProcessed: number; totalBytes: number; replacements?: number; stage?: "reindex" }
  | { type: "replaceStage"; stage: "reindex" }
  | { type: "replaceDone"; replacements: number; totalLines: number; totalBytes: number }
  | { type: "replaceError"; message: string }
  | { type: "saveStart"; totalBytes: number }
  | { type: "saveProgress"; bytesProcessed: number; totalBytes: number }
  | { type: "saveStage"; stage: "reindex" }
  | { type: "saved"; totalLines: number; totalBytes: number }
  | { type: "saveError"; message: string };

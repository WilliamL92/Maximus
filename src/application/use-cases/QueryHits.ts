import { navigateHits } from "../../domain/search/hit-navigation";
import { DocumentSession } from "../state/DocumentSession";

export interface LineSpan {
  lineFrom: number;
  lineTo: number;
}

/** Answers the webview's questions about the last search's hits. */
export class QueryHits {
  constructor(private readonly session: DocumentSession) {}

  /** Hits on the lines the webview shows; none for a span it got wrong. */
  range(requestId: number, span: LineSpan | null): void {
    if (!span) {
      this.session.post({ type: "hitsRange", requestId, hits: [] });
      return;
    }
    const hits = this.session.hits?.hitsInRange(span.lineFrom, span.lineTo) ?? [];
    this.session.post({ type: "hitsRange", requestId, lineFrom: span.lineFrom, lineTo: span.lineTo, hits });
  }

  navigate(requestId: number, direction: unknown, current: number): void {
    const hits = this.session.hits;
    if (!hits || hits.count === 0) {
      this.session.post({ type: "hitNav", requestId, hit: null, total: 0 });
      return;
    }
    const hit = hits.at(navigateHits(hits.count, direction, current));
    this.session.post({ type: "hitNav", requestId, hit, total: hits.count, truncated: hits.truncated });
  }
}

import { HitView } from "../../protocol/HostEvent";

/** A hit on a drawn line: the line itself is the window's key. */
export interface LineHit {
  readonly column: number;
  readonly length: number;
  readonly index: number;
}

/** The hits of the lines around the view, the only ones the webview holds:
 *  the full list stays in the host. */
export class HitWindow {
  private readonly byLine = new Map<number, LineHit[]>();
  private from = -1;
  private to = -1;

  on(line: number): readonly LineHit[] | undefined {
    return this.byLine.get(line);
  }

  covers(from: number, to: number): boolean {
    return this.from <= from && to <= this.to;
  }

  /** Marks the window stale; its hits stay drawn until new ones land. */
  forget(): void {
    this.from = -1;
    this.to = -1;
  }

  clear(): void {
    this.byLine.clear();
    this.forget();
  }

  /** A range the host refused comes back without bounds: NaN covers nothing. */
  fill(from: number | undefined, to: number | undefined, hits: readonly HitView[]): void {
    this.byLine.clear();
    this.from = from ?? NaN;
    this.to = to ?? NaN;
    for (const hit of hits) {
      let line = this.byLine.get(hit.line);
      if (!line) {
        line = [];
        this.byLine.set(hit.line, line);
      }
      line.push({ column: hit.column, length: hit.length, index: hit.index });
    }
  }
}

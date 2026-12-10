import { WebviewRequest } from "../../../protocol/WebviewRequest";
import { HostPort } from "../ports/HostPort";
import { LinesView } from "../ports/LinesView";
import { SyntaxHighlighter } from "../ports/SyntaxHighlighter";
import { Viewport } from "../ports/Viewport";

export class FakeHost implements HostPort {
  readonly posted: WebviewRequest[] = [];

  post(request: WebviewRequest): void {
    this.posted.push(request);
  }

  ofType<Type extends WebviewRequest["type"]>(type: Type): Array<Extract<WebviewRequest, { type: Type }>> {
    return this.posted.filter((request): request is Extract<WebviewRequest, { type: Type }> => request.type === type);
  }

  clear(): void {
    this.posted.length = 0;
  }
}

/** A scrolling element as a browser clamps it. */
export class FakeViewport implements Viewport {
  top = 0;
  height = 180;
  spacer = 0;
  focused = 0;
  selectionsCleared = 0;

  scrollTop(): number {
    return this.top;
  }

  setScrollTop(px: number): void {
    this.top = Math.max(0, Math.min(px, this.scrollHeight() - this.height));
  }

  clientHeight(): number {
    return this.height;
  }

  scrollHeight(): number {
    return Math.max(this.spacer, this.height);
  }

  setSpacerHeight(px: number): void {
    this.spacer = px;
  }

  focus(): void {
    this.focused++;
  }

  clearNativeSelection(): void {
    this.selectionsCleared++;
  }
}

export class FakeLinesView implements LinesView {
  lineHeight = 18;
  readonly draws: Array<[number, number]> = [];
  offset = Number.NaN;
  rangeEnd = Number.NaN;
  cleared = 0;
  carets = 0;
  gutterFor = -1;
  forgotten = 0;

  measure(): number {
    return this.lineHeight;
  }

  fitGutter(totalLines: number): void {
    this.gutterFor = totalLines;
  }

  forgetDrawn(): void {
    this.forgotten++;
  }

  clear(): void {
    this.cleared++;
  }

  draw(start: number, end: number): void {
    this.draws.push([start, end]);
  }

  place(offsetY: number, rangeEnd: number): void {
    this.offset = offsetY;
    this.rangeEnd = rangeEnd;
  }

  drawCaret(): void {
    this.carets++;
  }

  get lastDraw(): [number, number] | undefined {
    return this.draws[this.draws.length - 1];
  }
}

/** Wraps each line in a span, knows `js` only, throws on "boom". */
export class FakeSyntax implements SyntaxHighlighter {
  lookups = 0;

  supports(language: string): boolean {
    this.lookups++;
    return language === "js";
  }

  highlight(line: string): string {
    if (line === "boom") throw new Error("cannot parse");
    return `<span class="hljs-keyword">${line}</span>`;
  }
}

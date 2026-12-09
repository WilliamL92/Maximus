import { RangeEdit, TextPosition, TextRange } from "./TextPosition";

const keepLines = 2000;

/** The file as the webview knows it: its line count and a window of lines
 *  around the view, never the whole file. */
export class LineCache {
  totalLines = 0;
  private lines = new Map<number, string>();
  private readonly inFlight = new Set<number>();

  get(line: number): string | undefined {
    return this.lines.get(line);
  }

  set(line: number, text: string): void {
    this.lines.set(line, text);
  }

  lengthOf(line: number): number | null {
    const text = this.lines.get(line);
    return text === undefined ? null : text.length;
  }

  /** Calls `request` for each run of lines in [start, end) neither cached nor
   *  already asked for: fast key repeat would otherwise ask for them again. */
  forEachMissingRun(start: number, end: number, request: (start: number, end: number) => void): void {
    let runStart = -1;
    for (let line = start; line < end; line++) {
      const missing = !this.lines.has(line) && !this.inFlight.has(line);
      if (missing && runStart < 0) runStart = line;
      if (!missing && runStart >= 0) {
        request(runStart, line);
        runStart = -1;
      }
    }
    if (runStart >= 0) request(runStart, end);
  }

  markRequested(start: number, end: number): void {
    for (let line = start; line < end; line++) this.inFlight.add(line);
  }

  receive(start: number, lines: readonly string[]): void {
    for (let i = 0; i < lines.length; i++) {
      this.lines.set(start + i, lines[i]);
      this.inFlight.delete(start + i);
    }
  }

  invalidate(line: number): void {
    this.lines.delete(line);
    this.inFlight.delete(line);
  }

  clear(): void {
    this.lines.clear();
    this.inFlight.clear();
  }

  /** Drops the lines far from [start, end) once past `keepLines`, except
   *  `keepLine`: the caret's, so an edit there never waits for its text. */
  prune(start: number, end: number, keepLine: number): void {
    if (this.lines.size <= keepLines) return;
    const low = Math.max(0, start - keepLines / 2);
    const high = end + keepLines / 2;
    for (const line of this.lines.keys()) {
      if (line !== keepLine && (line < low || line > high)) this.lines.delete(line);
    }
  }

  /** Applies an edit to the cached text, moving the lines below it; null when
   *  an end of the span is not cached. Returns where the caret lands. */
  splice(edit: RangeEdit): { delta: number; caret: TextPosition } | null {
    const fromText = this.lines.get(edit.fromLine);
    const toText = edit.fromLine === edit.toLine ? fromText : this.lines.get(edit.toLine);
    if (fromText === undefined || toText === undefined) return null;
    const before = fromText.slice(0, Math.min(edit.fromCol, fromText.length));
    const after = toText.slice(Math.min(edit.toCol, toText.length));
    const newLines = (before + edit.replacement + after).split("\n");
    const delta = newLines.length - (edit.toLine - edit.fromLine + 1);
    if (delta !== 0) this.shift(edit, delta);
    for (let i = 0; i < newLines.length; i++) this.lines.set(edit.fromLine + i, newLines[i]);
    this.totalLines += delta;
    const last = newLines.length - 1;
    return { delta, caret: { line: edit.fromLine + last, col: newLines[last].length - after.length } };
  }

  private shift(span: TextRange, delta: number): void {
    const shifted = new Map<number, string>();
    for (const [line, text] of this.lines) {
      if (line <= span.fromLine) shifted.set(line, text);
      else if (line > span.toLine) shifted.set(line + delta, text);
    }
    this.lines = shifted;
  }
}

import { isLineBound } from "../../domain/search/line-bound-regex";
import { HitBatcher } from "./hit-batcher";

function lineText(text: string, start: number, feed: number): string {
  let end = feed === -1 ? text.length : feed;
  if (end > start && text.charCodeAt(end - 1) === 0x0d) end--;
  return text.slice(start, end);
}

/** Runs a pattern over decoded lines with the exact JavaScript semantics,
 *  each line on its own. While matches are rare and the pattern stays in a
 *  line, it first runs over the whole text, with `m`, to find the lines
 *  holding one: the others are neither cut out nor numbered. Where most
 *  lines match, searching each line straight away is cheaper. */
export class RegexLines {
  /** UTF-16 units of the current line already searched, for a line too
   *  long to be held whole. */
  private colBase = 0;
  private readonly regex: RegExp;
  private readonly finder: RegExp | null;
  private sparse = true;

  constructor(
    pattern: { source: string; flags: string },
    private readonly hits: HitBatcher,
  ) {
    this.regex = new RegExp(pattern.source, pattern.flags);
    this.finder = isLineBound(pattern.source) ? new RegExp(pattern.source, `${pattern.flags}m`) : null;
  }

  /** A piece of a line too long to be held whole: a match across a cut is
   *  missed. */
  scanPiece(text: string, line: number): void {
    this.scanLine(text, line, this.colBase);
    this.colBase += text.length;
  }

  /** `text` is whole lines, a last one without "\n" ending the range; the
   *  first is numbered `firstLine()`. Returns the number of the line after
   *  the text when every line was numbered. */
  scanText(text: string, firstLine: () => number): number | undefined {
    const base = this.colBase;
    this.colBase = 0;
    if (this.finder !== null && this.sparse) {
      this.scanCandidates(text, firstLine, base, this.finder);
      return undefined;
    }
    return this.scanEachLine(text, firstLine(), base);
  }

  private scanEachLine(text: string, first: number, base: number): number {
    let line = first;
    let matched = 0;
    for (let start = 0; start < text.length; ) {
      const feed = text.indexOf("\n", start);
      if (this.scanLine(lineText(text, start, feed), line, start === 0 ? base : 0)) matched++;
      line++;
      if (feed === -1) break;
      start = feed + 1;
    }
    this.judge(matched, line - first);
    return line;
  }

  private scanCandidates(text: string, firstLine: () => number, base: number, finder: RegExp): void {
    let first = -1;
    let line = -1;
    let lineStart = 0;
    let candidates = 0;
    for (let from = 0; from < text.length; ) {
      finder.lastIndex = from;
      const match = finder.exec(text);
      if (match === null) break;
      if (first < 0) line = first = firstLine();
      let feed = text.indexOf("\n", lineStart);
      for (; feed !== -1 && feed < match.index; feed = text.indexOf("\n", feed + 1)) {
        line++;
        lineStart = feed + 1;
      }
      this.scanLine(lineText(text, lineStart, feed), line, lineStart === 0 ? base : 0);
      candidates++;
      if (feed === -1) break;
      from = lineStart = feed + 1;
      line++;
    }
    if (candidates > 0) this.judge(candidates, line - first);
  }

  /** Lines seen after the last candidate are not counted: a guess on the
   *  dense side, which the next text, searched line by line, corrects. */
  private judge(matchedLines: number, lines: number): void {
    if (lines > 0) this.sparse = matchedLines * 2 < lines;
  }

  /** True when the line holds a match. */
  private scanLine(text: string, line: number, base: number): boolean {
    const regex = this.regex;
    regex.lastIndex = 0;
    let found = false;
    for (let match = regex.exec(text); match !== null; match = regex.exec(text)) {
      this.hits.emit(line, base + match.index, match[0].length);
      found = true;
      // An empty match would match again at the same place forever.
      if (match.index === regex.lastIndex) regex.lastIndex++;
    }
    return found;
  }
}

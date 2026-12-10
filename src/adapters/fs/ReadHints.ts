import { LineHint, SparseLineIndex } from "../../domain/index/SparseLineIndex";

const maxHints = 32;

/** Line starts a reader found lately: scrolling reads the same area again
 *  and again, and a known start nearer than the anchor saves the scan.
 *  Forgotten whenever the index changes. */
export class ReadHints {
  private hints: LineHint[] = [];
  private generation = -1;

  constructor(private readonly index: SparseLineIndex) {}

  /** The known line start nearest at or before `line`. */
  bestStart(line: number): LineHint {
    const index = this.index;
    if (this.generation !== index.generation) {
      this.hints = [];
      this.generation = index.generation;
    }
    const anchor = index.anchorIndexForLine(line);
    let best: LineHint = { line: index.anchorLines[anchor], offset: index.anchorOffsets[anchor] };
    for (const hint of this.hints) if (hint.line <= line && hint.line > best.line) best = hint;
    return { line: best.line, offset: best.offset };
  }

  /** `generation` is the index's when the read began: a rebuild while it
   *  ran makes what it found worthless. */
  remember(line: number, offset: number, generation: number): void {
    if (generation !== this.index.generation || generation !== this.generation) return;
    const known = this.hints.find((hint) => hint.line === line);
    if (known) {
      known.offset = offset;
      return;
    }
    if (this.hints.length >= maxHints) this.hints.shift();
    this.hints.push({ line, offset });
  }
}

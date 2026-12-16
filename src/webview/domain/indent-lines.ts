import { TextPosition, TextRange } from "./TextPosition";

export type IndentDirection = "in" | "out";

/** The webview edits only lines it holds: a larger block is left alone. */
export const maxIndentLines = 1000;

/** Lines `first` to `last`, both included. */
export interface LineBlock {
  first: number;
  last: number;
}

/** Lines that move together, as one edit: their text before and after. */
export interface ShiftedBlock {
  readonly first: number;
  readonly before: readonly string[];
  readonly after: readonly string[];
}

export type IndentPlan =
  | { readonly kind: "edits"; readonly blocks: readonly ShiftedBlock[] }
  /** Lines to load first: the key is dropped, as for any edit. */
  | { readonly kind: "fetch"; readonly blocks: readonly LineBlock[] }
  | { readonly kind: "none" };

export interface IndentOptions {
  readonly direction: IndentDirection;
  readonly tabSize: number;
  /** What a line cut for its length ends with: its hidden part would be lost. */
  readonly cutMark: string;
}

const none: IndentPlan = { kind: "none" };

/** The lines the spans touch, as in VS Code: a span's last line not when
 *  the span ends at its start. Blocks that meet become one. */
export function blocksOf(spans: readonly TextRange[]): LineBlock[] {
  const blocks = spans
    .map(({ fromLine, toLine, toCol }) => ({ first: fromLine, last: toLine > fromLine && toCol === 0 ? toLine - 1 : toLine }))
    .sort((a, b) => a.first - b.first);
  const merged: LineBlock[] = [];
  for (const block of blocks) {
    const last = merged.length > 0 ? merged[merged.length - 1] : null;
    if (last && block.first <= last.last + 1) last.last = Math.max(last.last, block.last);
    else merged.push(block);
  }
  return merged;
}

/** A tab before the line (an empty line stays empty), or one taken away:
 *  a leading tab, or the spaces back to the previous tab stop. */
export function shiftLine(text: string, direction: IndentDirection, tabSize: number): string {
  if (direction === "in") return text.length === 0 ? text : `\t${text}`;
  if (text.startsWith("\t")) return text.slice(1);
  let spaces = 0;
  while (spaces < text.length && text.charCodeAt(spaces) === 32) spaces++;
  return text.slice(Math.min(spaces, spaces % tabSize || tabSize));
}

/** Every line the spans touch, moved by a tab stop. */
export function planIndent(spans: readonly TextRange[], options: IndentOptions, lines: { get(line: number): string | undefined }): IndentPlan {
  const blocks = blocksOf(spans);
  if (blocks.reduce((count, block) => count + block.last - block.first + 1, 0) > maxIndentLines) return none;
  const shifted: ShiftedBlock[] = [];
  for (const block of blocks) {
    const texts: string[] = [];
    for (let line = block.first; line <= block.last; line++) {
      const text = lines.get(line);
      if (text === undefined) return { kind: "fetch", blocks };
      texts.push(text);
    }
    shifted.push(...runsOf(block.first, texts, options));
  }
  return shifted.length > 0 ? { kind: "edits", blocks: shifted } : none;
}

/** The lines between the cut ones, moved; a cut line stays as it is, out
 *  of every edit. Runs the shift leaves unchanged are dropped. */
function runsOf(first: number, texts: readonly string[], options: IndentOptions): ShiftedBlock[] {
  const runs: ShiftedBlock[] = [];
  let start = 0;
  for (let i = 0; i <= texts.length; i++) {
    if (i < texts.length && !texts[i].endsWith(options.cutMark)) continue;
    const before = texts.slice(start, i);
    const after = before.map((text) => shiftLine(text, options.direction, options.tabSize));
    if (after.some((text, k) => text !== before[k])) runs.push({ first: first + start, before, after });
    start = i + 1;
  }
  return runs;
}

/** Where `pos` stands once its line moved: with its text, at the line's
 *  start when the whitespace before it went. A position at a line's start
 *  stays there, so lines selected whole stay selected whole. */
export function shiftedPosition(pos: TextPosition, blocks: readonly ShiftedBlock[]): TextPosition {
  const block = blocks.find(({ first, before }) => pos.line >= first && pos.line < first + before.length);
  if (!block || pos.col === 0) return pos;
  const i = pos.line - block.first;
  return { line: pos.line, col: Math.max(0, pos.col + block.after[i].length - block.before[i].length) };
}

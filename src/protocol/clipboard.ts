/** A paste is one edit: the host takes 8 MiB, the line around it included. */
export const maxClipboardLength = 4 * 1024 * 1024;

export const lineEnd = Number.MAX_SAFE_INTEGER;

/** A column past its line's end stands for that end. */
export interface CopySpan {
  fromLine: number;
  fromCol: number;
  toLine: number;
  toCol: number;
}

export type CopyOutcome = "copied" | "tooLarge" | "cutLine" | "stale";

/** What a line cut at 64 KiB ends with once read. */
export function cutMark(label: string): string {
  return ` ${label}`;
}

/** Null when the part reaches into the mark of a cut line: not the file's text. */
export function partOfLine(span: CopySpan, line: number, text: string, mark: string): string | null {
  const from = line === span.fromLine ? span.fromCol : 0;
  const to = line === span.toLine ? span.toCol : lineEnd;
  if (text.endsWith(mark) && to > text.length - mark.length) return null;
  return text.slice(from, to);
}

/** As VS Code joins them: a whole line copied with no selection keeps its line feed. */
export function joinCopied(parts: readonly string[], wholeLines: boolean): string {
  return wholeLines ? parts.map((part) => `${part}\n`).join("") : parts.join("\n");
}

import { formatText } from "../../protocol/format-text";
import { WebviewText } from "../../protocol/webview-text";
import { TextPosition } from "./TextPosition";

export interface GotoTarget {
  readonly kind: "target";
  readonly line: number;
  /** The column as typed (1-based), when there is one. */
  readonly column: string | undefined;
}

/** What the Go to Line field holds: `line` or `line:column`, both 1-based. */
export type GotoInput = { readonly kind: "empty" } | { readonly kind: "invalid" } | GotoTarget;

export function parseGoto(value: string): GotoInput {
  const raw = value.trim();
  if (!raw) return { kind: "empty" };
  const match = /^(\d+)(?::(\d+))?$/.exec(raw);
  if (!match) return { kind: "invalid" };
  return { kind: "target", line: parseInt(match[1], 10), column: match[2] };
}

export function gotoHint(input: GotoInput, totalLines: number, text: WebviewText): string {
  if (input.kind === "empty") return "";
  if (input.kind === "invalid") return text.gotoInvalid;
  if (input.line < 1 || input.line > totalLines) return text.gotoOutOfRange;
  if (input.column) return formatText(text.gotoLineColumn, input.line, input.column);
  return formatText(text.gotoLine, input.line);
}

/** The 0-based position a target points at, kept inside the file. */
export function gotoPosition(target: GotoTarget, totalLines: number): TextPosition {
  const line = Math.max(0, Math.min(totalLines - 1, target.line - 1));
  const col = target.column ? Math.max(0, parseInt(target.column, 10) - 1) : 0;
  return { line, col };
}

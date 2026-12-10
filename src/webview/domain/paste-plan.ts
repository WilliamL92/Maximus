import { CopyMeta } from "./clipboard-data";
import { comparePositions, startOf, TextRange } from "./TextPosition";

/** Where a paste puts its text, as VS Code does: `each` gives each caret,
 *  in their order, its own text; `lines` puts a line copied with no
 *  selection above the line of each caret that selects nothing. */
export type PastePlan =
  | { readonly kind: "same"; readonly text: string }
  | { readonly kind: "each"; readonly texts: readonly string[] }
  | { readonly kind: "lines"; readonly text: string };

export function planPaste(text: string, selections: readonly TextRange[], meta: CopyMeta | null): PastePlan {
  if (meta?.fromEmptySelection) return text.indexOf("\n") === text.length - 1 ? { kind: "lines", text } : { kind: "same", text };
  if (selections.length < 2) return { kind: "same", text };
  const copied = meta?.multicursorText ?? null;
  const pieces = copied?.length === selections.length ? copied : spread(text, selections.length);
  if (!pieces) return { kind: "same", text };
  // The pieces go to the carets in file order.
  const order = selections.map((_, i) => i).sort((a, b) => comparePositions(startOf(selections[a]), startOf(selections[b])));
  const texts = selections.map(() => "");
  order.forEach((caret, rank) => (texts[caret] = pieces[rank]));
  return { kind: "each", texts };
}

/** A last line feed aside. */
function spread(text: string, carets: number): readonly string[] | null {
  const lines = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
  return lines.length === carets ? lines : null;
}

export function pastedLength(plan: PastePlan, carets: number): number {
  return plan.kind === "each" ? plan.texts.reduce((sum, text) => sum + text.length, 0) : plan.text.length * carets;
}

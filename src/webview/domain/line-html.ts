import { escapeHtml } from "../../protocol/escape-html";
import { LineHit } from "./HitWindow";

export interface CurrentHit {
  isCurrent(hit: LineHit): boolean;
}

/** Colors the cells of a delimited line by turns. Quotes are not parsed:
 *  a cheap pass, line by line. A tab stays a tab, so the caret's tab stops
 *  hold: the styles draw its arrow. */
export function delimitedHtml(line: string, separator: string): string {
  const separatorHtml =
    separator === "\t"
      ? '<span class="hljs-comment tab-mark">\t</span>'
      : `<span class="hljs-comment">${escapeHtml(separator)}</span>`;
  return line
    .split(separator)
    .map((cell, i) => `<span class="hljs-${i % 2 ? "string" : "number"}">${escapeHtml(cell)}</span>`)
    .join(separatorHtml);
}

export function hitClass(isCurrent: boolean): string {
  return isCurrent ? "hit current" : "hit";
}

/** The hits marked over the plain text, uncolored: for a line whose colored
 *  text does not match it character for character. */
export function plainHitsHtml(text: string, hits: readonly LineHit[], current: CurrentHit): string {
  let html = "";
  let pos = 0;
  for (const hit of hits) {
    const end = hit.column + hit.length;
    html += escapeHtml(text.slice(pos, hit.column));
    html += `<mark class="${hitClass(current.isCurrent(hit))}">${escapeHtml(text.slice(hit.column, end))}</mark>`;
    pos = end;
  }
  return html + escapeHtml(text.slice(pos));
}

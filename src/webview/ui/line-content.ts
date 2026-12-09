import { CurrentHit, hitClass, plainHitsHtml } from "../domain/line-html";
import { LineHit } from "../domain/HitWindow";

/** A text node of a line and where its text sits in the line. */
interface TextPiece {
  node: Text;
  start: number;
  end: number;
}

interface Cut {
  from: number;
  to: number;
  isCurrent: boolean;
}

/** The one place the page parses HTML: a line as the highlighter colored it,
 *  every character of its text escaped. */
export function setLineHtml(content: HTMLElement, html: string): void {
  // eslint-disable-next-line no-restricted-syntax -- highlighter output, its text escaped (escapeHtml or highlight.js)
  content.innerHTML = html;
}

/** Marks the hits of a line over its colored text, splitting text nodes and
 *  leaving the color spans whole, even for a hit that crosses tokens. */
export function markHits(content: HTMLElement, text: string, hits: readonly LineHit[], current: CurrentHit): void {
  const pieces: TextPiece[] = [];
  const length = collectText(content, pieces, 0);
  if (length !== text.length) {
    // The colored text is not the line character for character: marks over
    // it would drift, so the line is shown plain.
    setLineHtml(content, plainHitsHtml(text, hits, current));
    return;
  }
  // Back to front: splitting a node leaves the offsets before it valid.
  for (let i = pieces.length - 1; i >= 0; i--) splitPiece(pieces[i], hits, current);
}

function collectText(node: Node, pieces: TextPiece[], offset: number): number {
  let end = offset;
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes[i];
    if (child instanceof Text) {
      pieces.push({ node: child, start: end, end: end + child.data.length });
      end += child.data.length;
    } else if (child instanceof Element) {
      end = collectText(child, pieces, end);
    }
  }
  return end;
}

function splitPiece(piece: TextPiece, hits: readonly LineHit[], current: CurrentHit): void {
  const cuts = cutsOf(piece, hits, current);
  const parent = piece.node.parentNode;
  if (cuts.length === 0 || !parent) return;
  const text = piece.node.data;
  const fragment = document.createDocumentFragment();
  let pos = 0;
  for (const cut of cuts) {
    if (cut.from > pos) fragment.appendChild(document.createTextNode(text.slice(pos, cut.from)));
    const mark = document.createElement("mark");
    mark.className = hitClass(cut.isCurrent);
    mark.textContent = text.slice(cut.from, cut.to);
    fragment.appendChild(mark);
    pos = cut.to;
  }
  if (pos < text.length) fragment.appendChild(document.createTextNode(text.slice(pos)));
  parent.replaceChild(fragment, piece.node);
}

/** The parts of the hits inside a piece, in the piece's own offsets. */
function cutsOf(piece: TextPiece, hits: readonly LineHit[], current: CurrentHit): Cut[] {
  const cuts: Cut[] = [];
  for (const hit of hits) {
    const from = Math.max(hit.column, piece.start);
    const to = Math.min(hit.column + hit.length, piece.end);
    if (from < to) cuts.push({ from: from - piece.start, to: to - piece.start, isCurrent: current.isCurrent(hit) });
  }
  return cuts.sort((a, b) => a.from - b.from);
}

// Finds visible text that does not fit where it is shown: cut by an ancestor
// that clips (overflow hidden or clip, which is also how an ellipsis or a
// line clamp truncates), spilling out of an ancestor that draws a box
// (background, border, shadow), or past the window. What a scroller hides
// below or right is fine (it scrolls into view); the part it shows is judged
// further up.

import { beyond, drawsBox, paddingBox, tolerance, within, type Box } from "./box";

export interface Overflow {
  text: string;
  element: string;
  how: "cut by" | "spills out of" | "runs off the window from";
  px: number;
}

const skipped = "svg, option, select, textarea, script, style, noscript, template, [aria-hidden='true']";

export function findOverflows(): Overflow[] {
  const found: Overflow[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const overflow = overflowOf(node as Text);
    if (overflow) found.push(overflow);
  }
  return found;
}

function overflowOf(node: Text): Overflow | null {
  const parent = node.parentElement;
  const text = node.data.replace(/\s+/g, " ").trim();
  if (!text || !parent || parent.closest(skipped)) return null;
  if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  const box = textBox(node);
  return box ? leftBox(parent, text, box) : null;
}

/** The text's ink, without the spaces around it that a line end lets hang. */
function textBox(node: Text): Box | null {
  const start = node.data.search(/\S/);
  const end = node.data.trimEnd().length;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    top: Math.min(...rects.map((rect) => rect.top)),
    right: Math.max(...rects.map((rect) => rect.right)),
    bottom: Math.max(...rects.map((rect) => rect.bottom)),
  };
}

interface Ancestor {
  el: Element;
  style: CSSStyleDeclaration;
  rect: DOMRect;
}

const clips = (overflow: string) => /hidden|clip/.test(overflow);
const scrolls = ({ style }: Ancestor) => /auto|scroll/.test(style.overflowX + style.overflowY);
// A clipped box a pixel wide is the screen-reader-only pattern: nothing shows.
const unseen = ({ style, rect }: Ancestor) =>
  (clips(style.overflowX) || clips(style.overflowY)) && (rect.width <= 1 || rect.height <= 1);

function leftBox(start: Element, text: string, ink: Box): Overflow | null {
  let box: Box | null = ink;
  let placed = false;
  let el: Element | null = start;
  while (el && box) {
    const at: Ancestor = { el, style: getComputedStyle(el), rect: el.getBoundingClientRect() };
    const found = overflowAt(at, box, placed);
    if (found) return report(text, el, found.how, found.px);
    box = unseen(at) ? null : scrolls(at) ? within(box, paddingBox(el, at.rect)) : box;
    if (at.style.position === "fixed") break;
    placed ||= at.style.position === "absolute";
    el = at.style.position === "absolute" ? (el as HTMLElement).offsetParent : el.parentElement;
  }
  const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const px = box ? beyond(box, viewport, true, true) : 0;
  return px > tolerance ? report(text, start, "runs off the window from", px) : null;
}

/** What `box` overflows at one ancestor. Nothing scrolls back past a
 *  scroller's start: what a centred layout pushes above or left of it is lost. */
function overflowAt(at: Ancestor, box: Box, placed: boolean): Pick<Overflow, "how" | "px"> | null {
  const { el, style, rect } = at;
  const clipX = clips(style.overflowX);
  const clipY = clips(style.overflowY);
  if (unseen(at)) return null;
  const cut = clipX || clipY ? beyond(box, paddingBox(el, rect), clipX, clipY) : 0;
  if (cut > tolerance) return { how: "cut by", px: cut };
  if (scrolls(at)) {
    const frame = paddingBox(el, rect);
    const lost = Math.max(frame.left - el.scrollLeft - box.left, frame.top - el.scrollTop - box.top);
    return lost > tolerance ? { how: "cut by", px: lost } : null;
  }
  const spill = clipX || clipY || placed || !drawsBox(style) ? 0 : beyond(box, rect, true, true);
  return spill > tolerance ? { how: "spills out of", px: spill } : null;
}

function report(text: string, el: Element, how: Overflow["how"], px: number): Overflow {
  return { text: text.slice(0, 60), element: describe(el), how, px: Math.ceil(px) };
}

export function describe(el: Element): string {
  const label = el.getAttribute("aria-label") ?? el.getAttribute("role");
  const classes = [...el.classList].slice(0, 4).join(".");
  return `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ""}${label ? `[${label}]` : ""}`;
}

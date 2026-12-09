import { tolerance } from "./box";
import { describe, type Overflow } from "./overflow";

// Text a form control draws itself, out of the DOM's text nodes: the option a
// closed select shows, and the placeholder of an empty field. Either is cut
// when the control is narrower than what it shows.

export function findControlOverflows(): Overflow[] {
  const shown = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[aria-hidden='true']");
  const selects = [...document.querySelectorAll("select")].filter((select) => shown(select) && !select.multiple && select.size <= 1);
  const fields = [...document.querySelectorAll<HTMLInputElement>("input:placeholder-shown")].filter(shown);
  return [...selects.map(selectOverflow), ...fields.map(placeholderOverflow)].filter(
    (overflow): overflow is Overflow => overflow !== null,
  );
}

function selectOverflow(select: HTMLSelectElement): Overflow | null {
  const option = select.selectedOptions[0];
  if (!option?.text.trim()) return null;
  // The same select left to the width the browser gives the shown option alone.
  const probe = select.cloneNode(false) as HTMLSelectElement;
  probe.append(option.cloneNode(true));
  probe.style.cssText = "position: absolute; visibility: hidden; width: auto; min-width: 0; max-width: none";
  select.after(probe);
  const px = probe.offsetWidth - select.offsetWidth;
  probe.remove();
  return px > tolerance ? cut(option.text, select, px) : null;
}

function placeholderOverflow(field: HTMLInputElement): Overflow | null {
  const context = document.createElement("canvas").getContext("2d");
  if (!context || !field.placeholder.trim()) return null;
  const style = getComputedStyle(field);
  const placeholder = getComputedStyle(field, "::placeholder");
  context.font = `${placeholder.fontStyle} ${placeholder.fontWeight} ${placeholder.fontSize} ${placeholder.fontFamily}`;
  const edges = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
  const room = edges.reduce((width, edge) => width - parseFloat(style[edge]), field.getBoundingClientRect().width);
  const px = context.measureText(field.placeholder).width - room;
  return px > tolerance ? cut(field.placeholder, field, px) : null;
}

function cut(text: string, el: Element, px: number): Overflow {
  return { text: text.trim().slice(0, 60), element: describe(el), how: "cut by", px: Math.ceil(px) };
}

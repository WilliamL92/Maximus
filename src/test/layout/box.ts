// Where a box stands on screen, and whether an element draws one.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Under a pixel is rounding, not text that does not fit. */
export const tolerance = 1;

export function within(box: Box, frame: Box): Box | null {
  const left = Math.max(box.left, frame.left);
  const top = Math.max(box.top, frame.top);
  const right = Math.min(box.right, frame.right);
  const bottom = Math.min(box.bottom, frame.bottom);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function paddingBox(el: Element, rect: DOMRect): Box {
  const left = rect.left + el.clientLeft;
  const top = rect.top + el.clientTop;
  return { left, top, right: left + el.clientWidth, bottom: top + el.clientHeight };
}

export function beyond(box: Box, frame: Box, x: boolean, y: boolean): number {
  const across = x ? Math.max(frame.left - box.left, box.right - frame.right) : 0;
  const down = y ? Math.max(frame.top - box.top, box.bottom - frame.bottom) : 0;
  return Math.max(across, down, 0);
}

export function drawsBox(style: CSSStyleDeclaration): boolean {
  const border = ["top", "right", "bottom", "left"].some(
    (side) =>
      parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
      !/none|hidden/.test(style.getPropertyValue(`border-${side}-style`)) &&
      opaque(style.getPropertyValue(`border-${side}-color`)),
  );
  return border || opaque(style.backgroundColor) || style.backgroundImage !== "none" || style.boxShadow !== "none";
}

function opaque(color: string): boolean {
  return !/^transparent$|^rgba\(.*,\s*0(?:\.0+)?\)$|\/\s*0(?:\.0+)?\s*\)$/.test(color.trim());
}

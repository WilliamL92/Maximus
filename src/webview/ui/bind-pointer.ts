import { DragController } from "../application/DragController";
import { clearNativeSelection } from "./dom";
import { PointerLocator } from "./PointerLocator";

/** Clicks this close to the right edge land on the scrollbar. */
const scrollbarWidth = 16;
/** A drag this close to the top or bottom edge scrolls. */
const edgePx = 4;

/** A press places the caret, a drag selects, a double-click selects a word.
 *  No setPointerCapture: in the VS Code webview the capture drops as the
 *  pointer crosses a sub-pixel boundary, freezing the selection on one
 *  line; listeners on window follow the pointer anywhere. */
export function bindPointer(drag: DragController, viewport: HTMLElement, locator: PointerLocator): void {
  let caretPlaced = false;
  viewport.addEventListener("pointerdown", (event) => {
    caretPlaced = false;
    if (!drag.accepts(event.button, event.buttons, event.pointerType)) return;
    if (onScrollbar(viewport, event)) return;
    const pos = locator.position(event);
    if (!pos) return;
    drag.press(pos, event.shiftKey, event.pointerId);
    viewport.focus();
    clearNativeSelection();
    caretPlaced = true;
  });
  // The mousedown after it counts clicks at the system's speed: no dblclick
  // comes once the row pressed is redrawn, as the caret the press placed does.
  viewport.addEventListener("mousedown", (event) => {
    if (!caretPlaced) return;
    caretPlaced = false;
    event.preventDefault();
    if (event.detail === 2 && drag.selectWord(locator.position(event))) clearNativeSelection();
  });
  window.addEventListener("pointermove", (event) => {
    if (!drag.follows(event.pointerId)) return;
    clearNativeSelection();
    const rect = viewport.getBoundingClientRect();
    if (event.clientY < rect.top + edgePx) drag.autoScroll(-1);
    else if (event.clientY > rect.bottom - edgePx) drag.autoScroll(1);
    else drag.hover(locator.position(event));
  });
  const release = (pointerId: number | null): void => {
    if (drag.release(pointerId)) clearNativeSelection();
  };
  window.addEventListener("pointerup", (event) => release(event.pointerId));
  window.addEventListener("pointercancel", (event) => release(event.pointerId));
  window.addEventListener("blur", () => release(null));
}

/** Chromium hands a press on a scrollbar to the page as well. The bottom one,
 *  there while a line is wider than the view, lies below the client area. */
function onScrollbar(viewport: HTMLElement, event: PointerEvent): boolean {
  const box = viewport.getBoundingClientRect();
  return event.clientX > box.right - scrollbarWidth || event.clientY >= box.top + viewport.clientTop + viewport.clientHeight;
}

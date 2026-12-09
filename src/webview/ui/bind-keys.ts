import { KeyboardController } from "../application/KeyboardController";
import { isInputElement } from "./dom";

/** Keys and the browser's own selection: the editor draws its selection
 *  itself, so a native one would compete with it. */
export function bindKeys(keyboard: KeyboardController): void {
  document.addEventListener("selectstart", (event) => {
    if (isInputElement(event.target)) return;
    event.preventDefault();
  });
  // Ctrl+A fires no selectstart in most browsers: a native selection that
  // slips through is wiped before it is drawn over the editor's.
  document.addEventListener("selectionchange", () => {
    if (isInputElement(document.activeElement)) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    selection.removeAllRanges();
  });
  document.addEventListener("keydown", (event) => {
    if (keyboard.onKeyDown(event, isInputElement(document.activeElement))) event.preventDefault();
  });
}

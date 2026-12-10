import { ClipboardController } from "../application/ClipboardController";
import { editorDataType, readCopyMeta, writeCopyMeta } from "../domain/clipboard-data";
import { isInputElement } from "./dom";

/** A field of the bars keeps the browser's own copy and paste. */
function inField(event: Event): boolean {
  return isInputElement(event.target) || isInputElement(document.activeElement);
}

/** Copy, cut and paste reach the page as clipboard events, whichever way
 *  they are asked for: VS Code runs its clipboard commands (Ctrl+C, the
 *  Edit menu) in the focused webview. Each event is answered at once. */
export function bindClipboard(clipboard: ClipboardController): void {
  const copy = (event: ClipboardEvent, cut: boolean): void => {
    const data = event.clipboardData;
    if (!data || inField(event)) return;
    const copied = clipboard.copy(cut);
    if (!copied) return;
    event.preventDefault();
    data.setData("text/plain", copied.text);
    data.setData(editorDataType, writeCopyMeta(copied.meta));
  };
  document.addEventListener("copy", (event) => copy(event, false));
  document.addEventListener("cut", (event) => copy(event, true));
  document.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data || inField(event)) return;
    event.preventDefault();
    clipboard.paste(data.getData("text/plain"), readCopyMeta(data.getData(editorDataType)));
  });
}

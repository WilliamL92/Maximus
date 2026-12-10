import { describe, expect, it } from "vitest";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// A click puts the caret on the character under the pointer, in a real
// Chromium: the column is measured where the rows are drawn, and they move
// when the view scrolls sideways.

const text = Array.from({ length: 40 }, (_, id) => `  {"id":${id},"ts":"2026-12-09T12:12:01Z","level":"DEBUG","user":"${"u".repeat(200)}"},`);
const ready: HostEvent = { type: "ready", totalLines: text.length, totalBytes: 12_000, fileName: "logs.json", language: "plaintext", rev: 0, seen: 0 };

async function openFile(): Promise<void> {
  const { receive, posted } = showEditor("en");
  receive(ready);
  await atRest();
  const { requestId, start, end } = posted("requestLines");
  receive({ type: "lines", requestId, start, lines: text.slice(start, end), totalLines: text.length });
  await atRest();
}

/** Where the browser drew character `col` of `line`. */
function characterBox(line: number, col: number): DOMRect {
  const content = within(document, `.row[data-line="${line}"] .content`, HTMLElement);
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  let offset = col;
  for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
    if (offset < node.length) {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return range.getBoundingClientRect();
    }
    offset -= node.length;
  }
  throw new Error(`Line ${line} has no column ${col}`);
}

function click(x: number, y: number): void {
  const pointer = { clientX: x, clientY: y, button: 0, pointerType: "mouse", pointerId: 1, bubbles: true };
  byId("viewport", HTMLElement).dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  window.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
}

describe("a click in the text", () => {
  it.each([0, 123])("puts the caret before the character under the pointer, the view %ipx sideways", async (scrollLeft) => {
    await openFile();
    const viewport = byId("viewport", HTMLElement);
    viewport.scrollLeft = scrollLeft;
    await atRest();
    expect(viewport.scrollLeft).toBe(scrollLeft);
    // The "l" of "level" on the 6th line, clicked on its left quarter.
    const target = characterBox(5, 39);
    click(target.left + target.width / 4, target.top + target.height / 2);
    await atRest();
    const caret = within(document, ".caret", HTMLElement).getBoundingClientRect();
    expect(Math.abs(caret.left - target.left)).toBeLessThan(1);
    expect(caret.top).toBe(within(document, '.row[data-line="5"]', HTMLElement).getBoundingClientRect().top);
  });
});

import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, progressGone, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// The pointer in a real Chromium: a click puts the caret on the character
// under it, the view scrolled sideways or not, a double click selects the
// word there, and a press on a scrollbar only scrolls.

const text = Array.from({ length: 40 }, (_, id) => `  {"id":${id},"ts":"2026-12-09T12:12:01Z","level":"DEBUG","user":"${"u".repeat(200)}"},`);
const ready: HostEvent = { type: "ready", totalLines: text.length, totalBytes: 12_000, fileName: "logs.json", language: "plaintext", rev: 0, seen: 0 };

async function openFile(): Promise<HTMLElement> {
  const { receive, posted } = showEditor("en");
  receive(ready);
  await atRest();
  const { requestId, start, end } = posted("requestLines");
  receive({ type: "lines", requestId, start, lines: text.slice(start, end), totalLines: text.length });
  await progressGone();
  return byId("viewport", HTMLElement);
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

function rowAt(x: number, y: number): HTMLElement {
  const row = document.elementFromPoint(x, y)?.closest(".row");
  if (!(row instanceof HTMLElement)) throw new Error(`No row at ${x}, ${y}`);
  return row;
}

function caretBox(): DOMRect {
  return within(document, ".caret", HTMLElement).getBoundingClientRect();
}

function click(x: number, y: number): void {
  const pointer = { clientX: x, clientY: y, button: 0, pointerType: "mouse", pointerId: 1, bubbles: true };
  byId("viewport", HTMLElement).dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  window.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
}

describe("a click in the text", () => {
  it.each([0, 123])("puts the caret before the character under the pointer, the view %ipx sideways", async (scrollLeft) => {
    const viewport = await openFile();
    viewport.scrollLeft = scrollLeft;
    await atRest();
    expect(viewport.scrollLeft).toBe(scrollLeft);
    // The "l" of "level" on the 6th line, clicked on its left quarter.
    const target = characterBox(5, 39);
    click(target.left + target.width / 4, target.top + target.height / 2);
    await atRest();
    expect(Math.abs(caretBox().left - target.left)).toBeLessThan(1);
    expect(caretBox().top).toBe(rowAt(target.left, target.top + target.height / 2).getBoundingClientRect().top);
  });
});

describe("a double click", () => {
  it.each([0, 123])("selects the word under the pointer, each press held as a hand holds it, the view %ipx sideways", async (scrollLeft) => {
    const viewport = await openFile();
    viewport.scrollLeft = scrollLeft;
    await atRest();
    // The "v" of "level" on the 6th line. Held, the press redraws the rows.
    const target = characterBox(5, 41);
    const box = viewport.getBoundingClientRect();
    await userEvent.dblClick(viewport, { position: { x: target.left + target.width / 2 - box.left, y: target.top + target.height / 2 - box.top }, delay: 60 });
    await atRest();
    expect(document.querySelectorAll(".sel-line")).toHaveLength(1);
    const selection = within(document, ".sel-line", HTMLElement).getBoundingClientRect();
    expect(Math.abs(selection.left - characterBox(5, 39).left)).toBeLessThan(1);
    expect(Math.abs(selection.right - characterBox(5, 43).right)).toBeLessThan(1);
  });
});

describe("a press on the horizontal scrollbar", () => {
  it("leaves the caret where it was, while a click just above it lands on the row there", async () => {
    const viewport = await openFile();
    const box = viewport.getBoundingClientRect();
    const barTop = box.top + viewport.clientTop + viewport.clientHeight;
    expect(box.bottom).toBeGreaterThan(barTop);
    const before = caretBox();
    click(box.left + 200, barTop + 2);
    await atRest();
    expect([caretBox().left, caretBox().top]).toEqual([before.left, before.top]);
    click(box.left + 200, barTop - 2);
    await atRest();
    expect(caretBox().top).toBe(rowAt(box.left + 200, barTop - 2).getBoundingClientRect().top);
  });
});

import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, progressGone, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// Ctrl+D in a real Chromium: a double click selects a word, Ctrl+D adds
// its next match, every caret and selection is drawn where its text is,
// and a key types at each.

const text = Array.from({ length: 40 }, (_, id) => `{"id":${id},"level":"DEBUG"}`);
const ready: HostEvent = { type: "ready", totalLines: text.length, totalBytes: 2_000, fileName: "logs.json", language: "plaintext", rev: 0, seen: 0 };

async function openFile(): Promise<void> {
  const { receive, posted } = showEditor("en");
  receive(ready);
  await atRest();
  const { requestId, start, end } = posted("requestLines");
  receive({ type: "lines", requestId, start, lines: text.slice(start, end), totalLines: text.length });
  await progressGone();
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

function boxes(selector: string): DOMRect[] {
  return [...document.querySelectorAll(selector)].map((element) => element.getBoundingClientRect());
}

function press(key: string, init: KeyboardEventInit = {}): void {
  document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
}

function lineText(line: number): string | null {
  return within(document, `.row[data-line="${line}"] .content`, HTMLElement).textContent;
}

describe("Ctrl+D", () => {
  it("adds the next match to a word picked by a double click, draws both, and types at both", async () => {
    await openFile();
    // A real double click on the "e" of "level" on the 3rd line.
    const target = characterBox(2, 10);
    const viewport = byId("viewport", HTMLElement);
    const box = viewport.getBoundingClientRect();
    await userEvent.dblClick(viewport, { position: { x: target.left + target.width / 2 - box.left, y: target.top + target.height / 2 - box.top }, delay: 60 });
    await atRest();
    press("d", { ctrlKey: true });
    await atRest();
    const selections = boxes(".sel-line");
    expect(selections).toHaveLength(2);
    expect(boxes(".caret")).toHaveLength(2);
    selections.forEach((box, i) => {
      const [first, last] = [characterBox(2 + i, 9), characterBox(2 + i, 13)];
      expect(Math.abs(box.left - first.left)).toBeLessThan(1);
      expect(Math.abs(box.right - last.right)).toBeLessThan(1);
      expect(box.top).toBe(within(document, `.row[data-line="${2 + i}"]`, HTMLElement).getBoundingClientRect().top);
    });
    press("x");
    await atRest();
    expect([lineText(2), lineText(3), lineText(4)]).toEqual(['{"id":2,"x":"DEBUG"}', '{"id":3,"x":"DEBUG"}', '{"id":4,"level":"DEBUG"}']);
    const carets = boxes(".caret");
    expect(carets.map((box) => Math.round(box.left - characterBox(2, 10).left))).toEqual([0, 0]);
  });
});

import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, progressGone, Scene, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// Tabs in a real Chromium: the caret stands where the browser drew the
// character after a tab, a click there edits that character, and Shift+Tab
// takes the tab away, in a plain file as in a TSV one, whose tabs show as
// arrows.

const text = ["\tindented", "a\tb\tc", "plain"];

async function openFile(language: string): Promise<Scene> {
  const scene = showEditor("en");
  scene.receive({ type: "ready", totalLines: text.length, totalBytes: 40, fileName: "f", language, rev: 0, seen: 0 } satisfies HostEvent);
  await atRest();
  const { requestId, start, end } = scene.posted("requestLines");
  scene.receive({ type: "lines", requestId, start, lines: text.slice(start, end), totalLines: text.length });
  await progressGone();
  return scene;
}

/** Where the browser drew the left edge of character `col` of `line`. */
function leftOf(line: number, col: number): number {
  const content = within(document, `.row[data-line="${line}"] .content`, HTMLElement);
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  let offset = col;
  for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
    if (offset < node.length) {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return range.getBoundingClientRect().left;
    }
    offset -= node.length;
  }
  throw new Error(`Line ${line} has no column ${col}`);
}

async function clickAt(line: number, col: number): Promise<void> {
  const row = within(document, `.row[data-line="${line}"]`, HTMLElement).getBoundingClientRect();
  const viewport = byId("viewport", HTMLElement);
  const box = viewport.getBoundingClientRect();
  await userEvent.click(viewport, { position: { x: leftOf(line, col) + 1 - box.left, y: row.top + row.height / 2 - box.top } });
  await atRest();
}

describe.each(["plaintext", "tsv"])("tabs in a %s file", (language) => {
  it("draws the caret where the character after a tab is, and edits that one", async () => {
    const { posted } = await openFile(language);
    await clickAt(1, 4);
    expect(within(document, ".caret", HTMLElement).getBoundingClientRect().left).toBeCloseTo(leftOf(1, 4), 0);
    await userEvent.keyboard("{Delete}");
    expect(posted("edit")).toMatchObject({ line: 1, content: "a\tb\t", prev: "a\tb\tc" });
  });

  it("takes the tab away on Shift+Tab, the caret staying on its character", async () => {
    const { posted } = await openFile(language);
    await clickAt(0, 3);
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await atRest();
    expect(posted("edit")).toMatchObject({ line: 0, content: "indented", prev: "\tindented" });
    expect(within(document, ".caret", HTMLElement).getBoundingClientRect().left).toBeCloseTo(leftOf(0, 2), 0);
  });
});

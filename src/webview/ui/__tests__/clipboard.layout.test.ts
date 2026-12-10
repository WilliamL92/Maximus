import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, progressGone, Scene, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// Copy, cut and paste in a real Chromium, with the keys a user presses: the
// clipboard events reach the editor though nothing is selected natively,
// and what a copy writes comes back with the next paste. VS Code's own
// paste command (execCommand) cannot run in this browser: it allows it only
// in its window. Ctrl+L selects whole lines, to copy or cut them.

const text = Array.from({ length: 40 }, (_, line) => `line ${line}`);
const ready: HostEvent = { type: "ready", totalLines: text.length, totalBytes: 400, fileName: "f.txt", language: "plaintext", rev: 0, seen: 0 };

let copied = { text: "", meta: "" };
for (const type of ["copy", "cut"]) {
  // On window: after the page's own handler wrote the clipboard.
  window.addEventListener(type, (event) => {
    const data = (event as ClipboardEvent).clipboardData;
    copied = { text: data?.getData("text/plain") ?? "", meta: data?.getData("vscode-editor-data") ?? "" };
  });
}

async function openFile(): Promise<Scene> {
  const scene = showEditor("en");
  scene.receive(ready);
  await atRest();
  const { requestId, start, end } = scene.posted("requestLines");
  scene.receive({ type: "lines", requestId, start, lines: text.slice(start, end), totalLines: text.length });
  await progressGone();
  return scene;
}

const row = (line: number) => within(document, `.row[data-line="${line}"]`, HTMLElement);
const lineText = (line: number) => within(row(line), ".content", HTMLElement).textContent;

/** Where the browser drew the text of `line`. */
function textBox(line: number): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(within(row(line), ".content", HTMLElement));
  return range.getBoundingClientRect();
}

/** A real click on the middle of `line`'s row, at its first character. */
async function clickLine(line: number): Promise<void> {
  const viewport = byId("viewport", HTMLElement);
  const box = viewport.getBoundingClientRect();
  const target = within(row(line), ".content", HTMLElement).getBoundingClientRect();
  await userEvent.click(viewport, { position: { x: target.left - box.left + 2, y: target.top + target.height / 2 - box.top }, delay: 60 });
  await atRest();
}

async function keys(sequence: string): Promise<void> {
  await userEvent.keyboard(sequence);
  await atRest();
}

describe("the clipboard", () => {
  it("copies the caret's line with Ctrl+C, and Ctrl+V puts it above the line of the caret", async () => {
    const scene = await openFile();
    await clickLine(2);
    await keys("{Control>}c{/Control}");
    expect(copied.text).toBe("line 2\n");
    expect(JSON.parse(copied.meta)).toMatchObject({ isFromEmptySelection: true });
    await clickLine(5);
    await keys("{Control>}v{/Control}");
    expect(scene.posted("editRange")).toMatchObject({ fromLine: 5, fromCol: 0, toLine: 5, toCol: 0, replacement: "line 2\n" });
    expect([lineText(5), lineText(6)]).toEqual(["line 2", "line 5"]);
    const caret = within(document, ".caret", HTMLElement).getBoundingClientRect();
    expect(caret.top).toBeGreaterThanOrEqual(row(6).getBoundingClientRect().top);
    expect(caret.bottom).toBeLessThanOrEqual(row(6).getBoundingClientRect().bottom);
  });

  it("cuts a selection with Ctrl+X, and leaves a paste in the search field to the field", async () => {
    const scene = await openFile();
    await clickLine(3);
    await keys("{Shift>}{End}{/Shift}");
    await keys("{Control>}x{/Control}");
    expect(copied.text).toBe("line 3");
    const cut = scene.posted("editRange");
    expect(cut).toMatchObject({ fromLine: 3, fromCol: 0, toLine: 3, toCol: 6, replacement: "" });
    expect(lineText(3)).toBe("");
    await keys("{Control>}f{/Control}");
    await keys("{Control>}v{/Control}");
    expect(byId("searchInput", HTMLInputElement).value).toBe("line 3");
    expect(scene.posted("editRange")).toBe(cut);
  });

  it("selects the caret's line with Ctrl+L, line break included, one line more at each press", async () => {
    const scene = await openFile();
    await clickLine(4);
    await keys("{Control>}l{/Control}");
    const top = row(4).getBoundingClientRect().top;
    const drawn = [...document.querySelectorAll(".sel-line")].map((element) => element.getBoundingClientRect());
    const selected = drawn.find((box) => box.top === top);
    expect(selected && Math.abs(selected.left - textBox(4).left)).toBeLessThan(1);
    expect(selected?.right).toBeGreaterThan(textBox(4).right);
    await keys("{Control>}c{/Control}");
    expect([copied.text, JSON.parse(copied.meta).isFromEmptySelection]).toEqual(["line 4\n", false]);
    await keys("{Control>}l{/Control}");
    await keys("{Control>}x{/Control}");
    expect(copied.text).toBe("line 4\nline 5\n");
    expect(scene.posted("editRange")).toMatchObject({ fromLine: 4, fromCol: 0, toLine: 6, toCol: 0, replacement: "" });
    expect([lineText(4), lineText(5)]).toEqual(["line 6", "line 7"]);
  });

  it("answers the copy VS Code asks for through execCommand", async () => {
    await openFile();
    await clickLine(7);
    expect(document.execCommand("copy")).toBe(true);
    expect(copied.text).toBe("line 7\n");
  });
});

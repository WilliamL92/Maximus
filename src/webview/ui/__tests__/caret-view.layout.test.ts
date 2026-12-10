import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, progressGone, Scene, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// The caret moved by real keys at the top of a file, in a real Chromium:
// the view stays still while the caret is on a line it shows, and follows
// it past its bottom edge one line at a time, as in VS Code. The rows drawn
// above the view are fewer there than further down.

const text = Array.from({ length: 200 }, (_, line) => `line ${line}`);
const ready: HostEvent = { type: "ready", totalLines: text.length, totalBytes: 2000, fileName: "f.txt", language: "plaintext", rev: 0, seen: 0 };

function answer({ receive, posted }: Scene): void {
  const { requestId, start, end } = posted("requestLines");
  receive({ type: "lines", requestId, start, lines: text.slice(start, end), totalLines: text.length });
}

const row = (line: number) => within(document, `.row[data-line="${line}"]`, HTMLElement);

async function keys(sequence: string): Promise<void> {
  await userEvent.keyboard(sequence);
  await atRest();
}

describe("the view at the top of a file", () => {
  it("stays still while the caret moves on the lines it shows, then follows it one line at a time", async () => {
    const scene = showEditor("en");
    scene.receive(ready);
    await atRest();
    answer(scene);
    await progressGone();
    const viewport = byId("viewport", HTMLElement);
    const box = viewport.getBoundingClientRect();
    const target = within(row(3), ".content", HTMLElement).getBoundingClientRect();
    await userEvent.click(viewport, { position: { x: target.left - box.left + 2, y: target.top + target.height / 2 - box.top }, delay: 60 });
    await atRest();
    await keys("{ArrowUp}{ArrowUp}");
    expect(viewport.scrollTop).toBe(0);
    const rowHeight = row(0).getBoundingClientRect().height;
    const shown = Math.floor(viewport.clientHeight / rowHeight);
    await keys("{ArrowDown}".repeat(shown - 2));
    expect(viewport.scrollTop).toBe(0);
    await keys("{ArrowDown}{ArrowDown}");
    expect(viewport.scrollTop).toBe(2 * rowHeight);
    const caret = within(document, ".caret", HTMLElement).getBoundingClientRect();
    const bottom = box.top + viewport.clientTop + viewport.clientHeight;
    expect(caret.bottom).toBeLessThanOrEqual(bottom + 1);
    expect(caret.top).toBeGreaterThanOrEqual(bottom - 2 * rowHeight);
  });
});

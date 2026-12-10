import { describe, expect, it } from "vitest";
import { HostEvent } from "../../../protocol/HostEvent";
import { atRest, Scene, showEditor } from "../../../test/layout/scene";
import { byId, within } from "../dom";

// A huge file scrolled in a real Chromium. While its lines load they draw as
// "…": the view must keep its size, its scroll range and its sideways
// position, or a dragged thumb jumps as the scrollbars change length. The
// bottom of the scrollbar shows the last line.

const totalLines = 200_000_000;
const ready: HostEvent = { type: "ready", totalLines, totalBytes: 40 * 1024 ** 3, fileName: "huge.json", language: "plaintext", rev: 0, seen: 0 };
const lineAt = (n: number) => `  {"id":${n},"ts":"2026-12-09T12:12:01Z","level":"DEBUG","user":"${"u".repeat(60)}"},`;

/** Answers the last lines request, as the host does. */
function answer({ receive, posted }: Scene): void {
  const { requestId, start, end } = posted("requestLines");
  const lines = Array.from({ length: end - start }, (_, i) => lineAt(start + i));
  receive({ type: "lines", requestId, start, lines, totalLines });
}

/** The bar that shows "Done" after the index lingers, then the view grows. */
async function progressGone(): Promise<void> {
  while (!byId("progressBar", HTMLElement).classList.contains("hidden")) await atRest();
}

function shape(viewport: HTMLElement) {
  return { clientHeight: viewport.clientHeight, scrollHeight: viewport.scrollHeight, scrollLeft: viewport.scrollLeft };
}

describe("a huge file scrolled to its end", () => {
  it("keeps the view's size, scroll range and sideways position while lines load, then shows the last line", async () => {
    const scene = showEditor("en");
    scene.receive(ready);
    await atRest();
    answer(scene);
    await progressGone();
    const viewport = byId("viewport", HTMLElement);
    viewport.scrollLeft = 80;
    await atRest();
    const before = shape(viewport);
    expect(before).toEqual({ clientHeight: before.clientHeight, scrollHeight: 30_000_000, scrollLeft: 80 });
    const bottom = before.scrollHeight - before.clientHeight;
    for (const top of [bottom / 2, bottom - 30, bottom]) {
      viewport.scrollTop = top;
      await atRest();
      expect(shape(viewport)).toEqual(before);
      answer(scene);
      await atRest();
      expect(shape(viewport)).toEqual(before);
    }
    const last = within(document, `.row[data-line="${totalLines - 1}"]`, HTMLElement).getBoundingClientRect();
    const box = viewport.getBoundingClientRect();
    expect(Math.abs(last.bottom - (box.top + viewport.clientTop + viewport.clientHeight))).toBeLessThanOrEqual(2);
  });
});

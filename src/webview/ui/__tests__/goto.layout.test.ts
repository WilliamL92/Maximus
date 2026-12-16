import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { atRest, progressGone, Scene, showEditor } from "../../../test/layout/scene";

// Enter and Escape in a bar's field act on the bar only, in a real
// browser: Go to Line gives the focus back to the text before the key
// would reach the page's own handler.

const target = 191_226_067;

async function hugeFile(): Promise<Scene> {
  const scene = showEditor("en");
  scene.receive({ type: "ready", totalLines: 355_975_170, totalBytes: 42_949_733_765, fileName: "huge.json", language: "json", rev: 0, seen: 0 });
  await progressGone();
  document.getElementById("viewport")?.focus();
  return scene;
}

const isOpen = (id: string) => !document.getElementById(id)?.classList.contains("hidden");

describe("go to line", () => {
  it("goes to the line typed, and Enter types nothing in the file", async () => {
    const scene = await hugeFile();
    await userEvent.keyboard(`{Control>}g{/Control}${target}{Enter}`);
    await atRest();
    expect(isOpen("gotoBar")).toBe(false);
    const asked = scene.posted("requestLines");
    expect(asked.start < target && target < asked.end).toBe(true);
    expect(() => scene.posted("editRange")).toThrow();
    expect(() => scene.posted("edit")).toThrow();
  });

  it("closes only the bar whose field takes Escape", async () => {
    await hugeFile();
    await userEvent.keyboard("{Control>}f{/Control}");
    await userEvent.keyboard("{Control>}g{/Control}");
    document.getElementById("searchInput")?.focus();
    await userEvent.keyboard("{Escape}");
    await atRest();
    expect([isOpen("searchBar"), isOpen("gotoBar")]).toEqual([false, true]);
  });
});

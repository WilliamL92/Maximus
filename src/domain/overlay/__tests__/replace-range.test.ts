import { describe, expect, it } from "vitest";
import { EditOverlay } from "../EditOverlay";
import { replaceVirtualRange } from "../replace-range";
import { applyToVirtualRange } from "../virtual-lines";

const file = ["alpha", "bravo", "charlie", "delta"];
const original = { total: file.length, read: async (line: number) => file[line] };

async function view(overlay: EditOverlay): Promise<string[]> {
  const total = overlay.virtualLineCount(file.length);
  return applyToVirtualRange(overlay, { start: 0, end: total, originalTotal: file.length }, async (start, count) =>
    file.slice(start, start + count),
  );
}

describe("replaceVirtualRange", () => {
  it("rewrites part of one line", async () => {
    const overlay = new EditOverlay();
    const caret = await replaceVirtualRange(overlay, original, { fromLine: 1, fromCol: 1, toLine: 1, toCol: 4 }, "ING");
    expect(await view(overlay)).toEqual(["alpha", "bINGo", "charlie", "delta"]);
    expect(caret).toEqual({ caretLine: 1, caretCol: 4 });
  });

  it("joins the lines of a range spanning several lines", async () => {
    const overlay = new EditOverlay();
    const caret = await replaceVirtualRange(overlay, original, { fromLine: 0, fromCol: 2, toLine: 2, toCol: 3 }, "");
    expect(await view(overlay)).toEqual(["alrlie", "delta"]);
    expect(caret).toEqual({ caretLine: 0, caretCol: 2 });
  });

  it("splits a line on line feeds in the replacement", async () => {
    const overlay = new EditOverlay();
    const caret = await replaceVirtualRange(overlay, original, { fromLine: 3, fromCol: 2, toLine: 3, toCol: 2 }, "\nnew\n");
    expect(await view(overlay)).toEqual(["alpha", "bravo", "charlie", "de", "new", "lta"]);
    expect(caret).toEqual({ caretLine: 5, caretCol: 0 });
  });

  it("edits and splits lines that were inserted earlier", async () => {
    const overlay = new EditOverlay();
    overlay.insertAt(1, 0, ["one", "two"]);
    await replaceVirtualRange(overlay, original, { fromLine: 1, fromCol: 3, toLine: 1, toCol: 3 }, "!\nmid");
    expect(await view(overlay)).toEqual(["alpha", "one!", "mid", "two", "bravo", "charlie", "delta"]);
    await replaceVirtualRange(overlay, original, { fromLine: 2, fromCol: 0, toLine: 4, toCol: 2 }, "");
    expect(await view(overlay)).toEqual(["alpha", "one!", "avo", "charlie", "delta"]);
  });

  it("clamps columns past the end of a line", async () => {
    const overlay = new EditOverlay();
    await replaceVirtualRange(overlay, original, { fromLine: 0, fromCol: 99, toLine: 1, toCol: 0 }, " ");
    expect(await view(overlay)).toEqual(["alpha bravo", "charlie", "delta"]);
  });

  it("refuses a reversed or out of bounds range", async () => {
    const overlay = new EditOverlay();
    await expect(replaceVirtualRange(overlay, original, { fromLine: 2, fromCol: 0, toLine: 1, toCol: 0 }, "")).rejects.toThrow(
      "invalid range",
    );
    await expect(replaceVirtualRange(overlay, original, { fromLine: 1, fromCol: 3, toLine: 1, toCol: 1 }, "")).rejects.toThrow(
      "invalid range",
    );
    await expect(replaceVirtualRange(overlay, original, { fromLine: 9, fromCol: 0, toLine: 9, toCol: 0 }, "")).rejects.toThrow(
      "out of range",
    );
    expect(overlay.isDirty()).toBe(false);
  });
});

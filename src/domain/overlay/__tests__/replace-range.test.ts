import { describe, expect, it } from "vitest";
import { PartialLineError, StaleRangeError } from "../../errors/MaximusError";
import { EditOverlay } from "../EditOverlay";
import { RangeEdit, VirtualRange, replaceVirtualRange } from "../replace-range";
import { applyToVirtualRange } from "../virtual-lines";

const file = ["alpha", "bravo", "charlie", "delta"];
const original = { total: file.length, read: async (line: number) => file[line] };

async function view(overlay: EditOverlay): Promise<string[]> {
  const total = overlay.virtualLineCount(file.length);
  return applyToVirtualRange(overlay, { start: 0, end: total, originalTotal: file.length }, async (start, count) =>
    file.slice(start, start + count),
  );
}

function span(fromLine: number, fromCol: number, toLine: number, toCol: number): VirtualRange {
  return { fromLine, fromCol, toLine, toCol };
}

function edit(overlay: EditOverlay, range: VirtualRange, replacement: string, expected?: RangeEdit["expect"]) {
  return replaceVirtualRange(overlay, original, { range, replacement, expect: expected });
}

describe("replaceVirtualRange", () => {
  it("rewrites part of one line", async () => {
    const overlay = new EditOverlay();
    const result = await edit(overlay, span(1, 1, 1, 4), "ING");
    expect(await view(overlay)).toEqual(["alpha", "bINGo", "charlie", "delta"]);
    expect(result).toMatchObject({ caretLine: 1, caretCol: 4, startCol: 1 });
  });

  it("joins the lines of a range spanning several lines", async () => {
    const overlay = new EditOverlay();
    const result = await edit(overlay, span(0, 2, 2, 3), "");
    expect(await view(overlay)).toEqual(["alrlie", "delta"]);
    expect(result).toMatchObject({ caretLine: 0, caretCol: 2 });
  });

  it("splits a line on line feeds in the replacement", async () => {
    const overlay = new EditOverlay();
    const result = await edit(overlay, span(3, 2, 3, 2), "\nnew\n");
    expect(await view(overlay)).toEqual(["alpha", "bravo", "charlie", "de", "new", "lta"]);
    expect(result).toMatchObject({ caretLine: 5, caretCol: 0 });
  });

  it("edits, splits and joins lines that were inserted earlier", async () => {
    const overlay = new EditOverlay();
    await edit(overlay, span(0, 5, 0, 5), "\none\ntwo");
    expect(await view(overlay)).toEqual(["alpha", "one", "two", "bravo", "charlie", "delta"]);
    await edit(overlay, span(1, 3, 1, 3), "!\nmid");
    expect(await view(overlay)).toEqual(["alpha", "one!", "mid", "two", "bravo", "charlie", "delta"]);
    await edit(overlay, span(1, 1, 3, 1), "");
    expect(await view(overlay)).toEqual(["alpha", "owo", "bravo", "charlie", "delta"]);
    await edit(overlay, span(1, 0, 3, 2), "");
    expect(await view(overlay)).toEqual(["alpha", "arlie", "delta"]);
  });

  it("joins across keys from an inserted line to an inserted line", async () => {
    const overlay = new EditOverlay();
    await edit(overlay, span(0, 5, 0, 5), "\nx1\nx2");
    await edit(overlay, span(5, 0, 5, 0), "y1\ny2\n");
    expect(await view(overlay)).toEqual(["alpha", "x1", "x2", "bravo", "charlie", "y1", "y2", "delta"]);
    await edit(overlay, span(2, 1, 6, 1), "+");
    expect(await view(overlay)).toEqual(["alpha", "x1", "x+2", "delta"]);
  });

  it("clamps columns past the end of a line", async () => {
    const overlay = new EditOverlay();
    const result = await edit(overlay, span(0, 99, 1, 0), " ");
    expect(await view(overlay)).toEqual(["alpha bravo", "charlie", "delta"]);
    expect(result.startCol).toBe(5);
  });

  it("hands the touched keys before and after, to undo and redo", async () => {
    const overlay = new EditOverlay();
    const result = await edit(overlay, span(1, 0, 2, 0), "new\n");
    const edited = await view(overlay);
    overlay.restoreDelta(result.before);
    expect(await view(overlay)).toEqual(file);
    overlay.restoreDelta(result.after);
    expect(await view(overlay)).toEqual(edited);
  });

  it("changes nothing when an end no longer holds what was expected", async () => {
    const overlay = new EditOverlay();
    await expect(edit(overlay, span(0, 0, 1, 0), "", { from: "ALPHA" })).rejects.toBeInstanceOf(StaleRangeError);
    await expect(edit(overlay, span(0, 0, 1, 0), "", { from: "alpha", to: "other" })).rejects.toBeInstanceOf(StaleRangeError);
    expect(overlay.isDirty()).toBe(false);
    await edit(overlay, span(0, 0, 1, 0), "", { from: "alpha", to: "bravo" });
    expect(await view(overlay)).toEqual(["bravo", "charlie", "delta"]);
  });

  it("refuses a reversed or out of bounds range", async () => {
    const overlay = new EditOverlay();
    await expect(edit(overlay, span(2, 0, 1, 0), "")).rejects.toThrow("invalid range");
    await expect(edit(overlay, span(1, 3, 1, 1), "")).rejects.toThrow("invalid range");
    await expect(edit(overlay, span(9, 0, 9, 0), "")).rejects.toThrow("out of range");
    expect(overlay.isDirty()).toBe(false);
  });
});

describe("replaceVirtualRange on a line shown truncated", () => {
  const partial = {
    total: 2,
    read: async (line: number) => {
      if (line === 0) throw new PartialLineError("long…");
      return "short";
    },
  };

  it("takes the line whole or not at all", async () => {
    const overlay = new EditOverlay();
    await expect(replaceVirtualRange(overlay, partial, { range: span(0, 2, 0, 5), replacement: "x" })).rejects.toBeInstanceOf(PartialLineError);
    await expect(replaceVirtualRange(overlay, partial, { range: span(0, 0, 0, 2), replacement: "x" })).rejects.toBeInstanceOf(PartialLineError);
    expect(overlay.isDirty()).toBe(false);
    await replaceVirtualRange(overlay, partial, { range: span(0, 0, 0, 5), replacement: "x" });
    expect(overlay.patchOf(0)).toBe("x");
  });

  it("joins the next line over a truncated one taken whole", async () => {
    const overlay = new EditOverlay();
    await replaceVirtualRange(overlay, partial, { range: span(0, 0, 1, 0), replacement: "" });
    expect([overlay.patchOf(0), overlay.isDeleted(1)]).toEqual(["short", true]);
  });
});

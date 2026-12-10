import { describe, expect, it } from "vitest";
import { EditOverlay } from "../EditOverlay";
import { applyToVirtualRange, origToVirtual, readVirtualLine, virtualToOrig } from "../virtual-lines";

const file = ["l0", "l1", "l2", "l3", "l4", "l5"];
const original = { total: file.length, read: async (line: number) => file[line] };
const readRange = async (start: number, count: number) => file.slice(start, start + count);

/** l0, IN-A, IN-B, l1, L2 (patched), l4 (l3 deleted), IN-C, l5 */
function edited(): EditOverlay {
  const overlay = new EditOverlay();
  overlay.insertions.set(1, ["IN-A", "IN-B"]);
  overlay.setLine(2, "L2");
  overlay.deletions.add(3);
  overlay.insertions.set(5, ["IN-C"]);
  overlay.changed();
  return overlay;
}

describe("virtualToOrig", () => {
  it("maps every virtual line to its source", () => {
    const overlay = edited();
    const positions = [0, 1, 2, 3, 4, 5, 6, 7].map((line) => virtualToOrig(overlay, line, file.length));
    expect(positions).toEqual([
      { origLine: 0, insertOffset: -1 },
      { origLine: 1, insertOffset: 0 },
      { origLine: 1, insertOffset: 1 },
      { origLine: 1, insertOffset: -1 },
      { origLine: 2, insertOffset: -1 },
      { origLine: 4, insertOffset: -1 },
      { origLine: 5, insertOffset: 0 },
      { origLine: 5, insertOffset: -1 },
    ]);
  });

  it("has nothing before the start or past the end", () => {
    expect(virtualToOrig(edited(), -1, file.length)).toBeNull();
    expect(virtualToOrig(edited(), 8, file.length)).toBeNull();
  });
});

describe("origToVirtual", () => {
  it("numbers an original line after the lines added and removed above it", () => {
    const overlay = edited();
    expect([0, 1, 2, 3, 4, 5].map((line) => origToVirtual(overlay, line))).toEqual([0, 3, 4, null, 5, 7]);
  });

  it("undoes virtualToOrig on every original line, across a deleted block", () => {
    const overlay = new EditOverlay();
    overlay.deletions.addRange(2, 5);
    overlay.insertions.set(3, ["in the block"]);
    overlay.insertions.set(6, ["a", "b"]);
    overlay.changed();
    for (let line = 0; line < 9; line++) {
      const position = virtualToOrig(overlay, line, 8);
      if (position && position.insertOffset === -1) expect(origToVirtual(overlay, position.origLine)).toBe(line);
    }
    expect(origToVirtual(overlay, 5)).toBe(3);
  });

  it("is the identity while no line was added or removed", () => {
    const overlay = new EditOverlay();
    overlay.setLine(4, "patched");
    expect(origToVirtual(overlay, 4)).toBe(4);
  });
});

describe("virtualToOrig without structure", () => {
  it("is the identity while no line was added or removed", () => {
    const overlay = new EditOverlay();
    overlay.setLine(1, "patched");
    expect(virtualToOrig(overlay, 2, 3)).toEqual({ origLine: 2, insertOffset: -1 });
    expect(virtualToOrig(overlay, 3, 3)).toBeNull();
  });

  it("still shows lines inserted inside a deleted block", () => {
    const overlay = new EditOverlay();
    overlay.deletions.addRange(1, 4);
    overlay.insertions.set(2, ["kept"]);
    overlay.changed();
    expect(virtualToOrig(overlay, 1, 6)).toEqual({ origLine: 2, insertOffset: 0 });
    expect(virtualToOrig(overlay, 2, 6)).toEqual({ origLine: 4, insertOffset: -1 });
  });
});

describe("readVirtualLine", () => {
  it("reads inserted, patched and untouched lines", async () => {
    const overlay = edited();
    expect(await readVirtualLine(overlay, 2, original)).toBe("IN-B");
    expect(await readVirtualLine(overlay, 4, original)).toBe("L2");
    expect(await readVirtualLine(overlay, 5, original)).toBe("l4");
  });

  it("refuses a line past the end", async () => {
    await expect(readVirtualLine(edited(), 8, original)).rejects.toThrow("virtual line 8 out of range");
  });
});

describe("applyToVirtualRange", () => {
  it("builds the lines of a window with one read", async () => {
    const reads: Array<[number, number]> = [];
    const read = async (start: number, count: number) => {
      reads.push([start, count]);
      return readRange(start, count);
    };
    const lines = await applyToVirtualRange(edited(), { start: 0, end: 8, originalTotal: file.length }, read);
    expect(lines).toEqual(["l0", "IN-A", "IN-B", "l1", "L2", "l4", "IN-C", "l5"]);
    expect(reads).toEqual([[0, 6]]);
  });

  it("stops at the end and answers an empty window", async () => {
    const lines = await applyToVirtualRange(edited(), { start: 6, end: 20, originalTotal: file.length }, readRange);
    expect(lines).toEqual(["IN-C", "l5"]);
    expect(await applyToVirtualRange(edited(), { start: 3, end: 3, originalTotal: file.length }, readRange)).toEqual([]);
  });

  it("reads apart original lines far from each other", async () => {
    const reads: Array<[number, number]> = [];
    const overlay = new EditOverlay();
    overlay.deletions.addRange(1, 999);
    overlay.changed();
    const big = { start: 0, end: 2, originalTotal: 1000 };
    const lines = await applyToVirtualRange(overlay, big, async (start, count) => {
      reads.push([start, count]);
      return Array.from({ length: count }, (_, k) => `line ${start + k}`);
    });
    expect(lines).toEqual(["line 0", "line 999"]);
    expect(reads).toEqual([
      [0, 1],
      [999, 1],
    ]);
  });

  it("reads nothing for a window fully past the end or of inserted lines only", async () => {
    let calls = 0;
    const counting = async (start: number, count: number) => {
      calls++;
      return readRange(start, count);
    };
    expect(await applyToVirtualRange(edited(), { start: 9, end: 12, originalTotal: file.length }, counting)).toEqual([]);
    const onlyInserted = new EditOverlay();
    onlyInserted.insertions.set(0, ["only"]);
    onlyInserted.changed();
    expect(await applyToVirtualRange(onlyInserted, { start: 0, end: 1, originalTotal: 0 }, counting)).toEqual(["only"]);
    expect(calls).toBe(0);
  });
});

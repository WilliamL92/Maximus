import { describe, expect, it } from "vitest";
import { patchSparseIndex } from "../patch-sparse-index";
import { anchorsHold, fixedLines, indexOf } from "./index-fixture";

const text = fixedLines(200);

function splice(start: number, end: number, insert: string): string {
  return text.slice(0, start) + insert + text.slice(end);
}

describe("patchSparseIndex", () => {
  it("moves and renumbers the anchors after inserted lines", () => {
    const index = indexOf(text, 16);
    const edited = splice(100, 100, "new1\nnew2\n");
    expect(patchSparseIndex(index, [{ start: 100, end: 100, deltaBytes: 10, deltaLines: 2 }], edited.length, true)).toBe(true);
    expect(Array.from(index.anchorLines.slice(0, 4))).toEqual([0, 16, 34, 50]);
    expect(Array.from(index.anchorOffsets.slice(0, 4))).toEqual([0, 80, 170, 250]);
    expect([index.totalLines, index.eofOffset]).toEqual([202, 1010]);
    expect(anchorsHold(index, edited)).toBe(true);
  });

  it("keeps an anchor where a replaced range starts and drops one inside", () => {
    const index = indexOf(text, 16);
    const edited = splice(160, 168, "X\n");
    const shifts = [{ start: 160, end: 168, deltaBytes: -6, deltaLines: 0 }];
    expect(patchSparseIndex(index, shifts, edited.length, true)).toBe(true);
    expect(Array.from(index.anchorLines.slice(1, 4))).toEqual([16, 32, 48]);
    expect(Array.from(index.anchorOffsets.slice(1, 4))).toEqual([80, 160, 234]);
    expect(anchorsHold(index, edited)).toBe(true);
    const again = indexOf(text, 16);
    const across = splice(158, 163, "ab\ncd");
    expect(patchSparseIndex(again, [{ start: 158, end: 163, deltaBytes: 0, deltaLines: 0 }], across.length, true)).toBe(true);
    expect(Array.from(again.anchorLines.slice(0, 3))).toEqual([0, 16, 48]);
    expect(anchorsHold(again, across)).toBe(true);
  });

  it("collapses the anchor at the end of a deleted block onto its start", () => {
    const index = indexOf(text, 16);
    const edited = splice(80, 160, "");
    expect(patchSparseIndex(index, [{ start: 80, end: 160, deltaBytes: -80, deltaLines: -16 }], edited.length, true)).toBe(true);
    expect(Array.from(index.anchorLines.slice(0, 4))).toEqual([0, 16, 32, 48]);
    expect(index.totalLines).toBe(184);
    expect(anchorsHold(index, edited)).toBe(true);
  });

  it("counts a last line left without a line feed", () => {
    const index = indexOf(text, 16);
    expect(patchSparseIndex(index, [{ start: 999, end: 1000, deltaBytes: -1, deltaLines: -1 }], 999, false)).toBe(true);
    expect([index.totalLines, index.hasTrailingLine, index.eofOffset]).toEqual([200, true, 999]);
  });

  it("leaves the index alone when the result would be degraded", () => {
    const index = indexOf(text, 16);
    const before = { lines: index.anchorLines, generation: index.generation };
    expect(patchSparseIndex(index, [{ start: 100, end: 100, deltaBytes: 1000, deltaLines: 200 }], 2000, true)).toBe(false);
    expect(patchSparseIndex(index, [{ start: 1000, end: 1000, deltaBytes: 1000, deltaLines: 200 }], 2000, true)).toBe(false);
    expect(patchSparseIndex(index, [{ start: 0, end: 1000, deltaBytes: -1000, deltaLines: -201 }], 0, false)).toBe(false);
    expect(patchSparseIndex(index, [], -1, true)).toBe(false);
    expect([index.anchorLines, index.generation]).toEqual([before.lines, before.generation]);
  });
});

import { describe, expect, it } from "vitest";
import { anchorsOf, SparseLineIndex } from "../SparseLineIndex";
import { splitByAnchors, splitBytes, workerCount } from "../worker-plan";

const mb = 1024 * 1024;

describe("workerCount", () => {
  it("uses every core by default and never more than the cores", () => {
    expect(workerCount(512 * mb, 0, 8)).toBe(8);
    expect(workerCount(512 * mb, -1, 8)).toBe(8);
    expect(workerCount(512 * mb, 32, 8)).toBe(8);
    expect(workerCount(512 * mb, 3, 8)).toBe(3);
  });

  it("uses one worker below 16 MB and at least 8 MB per worker", () => {
    expect(workerCount(15 * mb, 0, 8)).toBe(1);
    expect(workerCount(20 * mb, 0, 8)).toBe(2);
    expect(workerCount(0, 0, 8)).toBe(1);
  });

  it("takes a fractional or non numeric setting safely", () => {
    expect(workerCount(512 * mb, 2.7, 8)).toBe(2);
    expect(workerCount(512 * mb, 0.5, 8)).toBe(8);
    expect(workerCount(512 * mb, "4", 8)).toBe(8);
    expect(workerCount(512 * mb, Number.NaN, 8)).toBe(8);
  });
});

describe("splitBytes", () => {
  it("cuts equal shares, the last one taking the rest", () => {
    expect(splitBytes(10, 3)).toEqual([
      { startByte: 0, endByte: 4 },
      { startByte: 4, endByte: 8 },
      { startByte: 8, endByte: 10 },
    ]);
  });

  it("drops empty shares", () => {
    expect(splitBytes(2, 4)).toEqual([
      { startByte: 0, endByte: 1 },
      { startByte: 1, endByte: 2 },
    ]);
  });
});

describe("splitByAnchors", () => {
  function anchored(lines: number[], offsets: number[]): SparseLineIndex {
    const index = new SparseLineIndex(16);
    index.anchorLines = anchorsOf(lines);
    index.anchorOffsets = anchorsOf(offsets);
    return index;
  }
  const index = anchored([0, 16, 32, 48, 64], [0, 100, 200, 300, 400]);

  it("starts each range on an anchor and knows its first and last lines", () => {
    expect(splitByAnchors(index, 450, 2)).toEqual([
      { startByte: 0, endByte: 200, startLine: 0, endLine: 32 },
      { startByte: 200, endByte: 450, startLine: 32, endLine: 283 },
    ]);
  });

  it("falls back to one range for one worker or no anchors", () => {
    expect(splitByAnchors(index, 450, 1)).toEqual([{ startByte: 0, endByte: 450, startLine: 0, endLine: 451 }]);
    expect(splitByAnchors(new SparseLineIndex(16), 450, 4)).toEqual([{ startByte: 0, endByte: 450, startLine: 0, endLine: 451 }]);
  });

  it("skips ranges that would start on the same anchor or at the end", () => {
    const small = anchored([0, 16], [0, 100]);
    expect(splitByAnchors(small, 150, 3)).toEqual([
      { startByte: 0, endByte: 100, startLine: 0, endLine: 16 },
      { startByte: 100, endByte: 150, startLine: 16, endLine: 67 },
    ]);
    expect(splitByAnchors(small, 100, 2)).toEqual([{ startByte: 0, endByte: 100, startLine: 0, endLine: 101 }]);
    expect(splitByAnchors(small, 0, 1)).toEqual([]);
  });

  it("starts from a given anchor and shares only what lies past it", () => {
    expect(splitByAnchors(index, 450, 2, 2)).toEqual([
      { startByte: 200, endByte: 300, startLine: 32, endLine: 48 },
      { startByte: 300, endByte: 450, startLine: 48, endLine: 199 },
    ]);
    expect(splitByAnchors(index, 300, 3, 1)).toEqual([
      { startByte: 100, endByte: 200, startLine: 16, endLine: 32 },
      { startByte: 200, endByte: 300, startLine: 32, endLine: 133 },
    ]);
  });
});

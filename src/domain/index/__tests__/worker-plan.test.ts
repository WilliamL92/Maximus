import { describe, expect, it } from "vitest";
import { SparseLineIndex } from "../SparseLineIndex";
import { splitByAnchors, splitBytes, workerCount } from "../worker-plan";

const mb = 1024 * 1024;

describe("workerCount", () => {
  it("uses every core by default and never more than the cores", () => {
    expect(workerCount(512 * mb, 0, 8)).toBe(8);
    expect(workerCount(512 * mb, -1, 8)).toBe(8);
    expect(workerCount(512 * mb, 32, 8)).toBe(8);
    expect(workerCount(512 * mb, 3, 8)).toBe(3);
  });

  it("uses one worker below 16 MB and at least 4 MB per worker", () => {
    expect(workerCount(15 * mb, 0, 8)).toBe(1);
    expect(workerCount(20 * mb, 0, 8)).toBe(5);
    expect(workerCount(0, 0, 8)).toBe(1);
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
  const index = new SparseLineIndex(10);
  index.offsets.push(100, 200, 300, 400);

  it("starts each range on an anchor and knows its first line", () => {
    expect(splitByAnchors(index, 450, 2)).toEqual([
      { startByte: 0, endByte: 200, startLine: 0 },
      { startByte: 200, endByte: 450, startLine: 20 },
    ]);
  });

  it("falls back to one range for one worker or no anchors", () => {
    expect(splitByAnchors(index, 450, 1)).toEqual([{ startByte: 0, endByte: 450, startLine: 0 }]);
    expect(splitByAnchors(new SparseLineIndex(10), 450, 4)).toEqual([{ startByte: 0, endByte: 450, startLine: 0 }]);
  });

  it("skips ranges that would start on the same anchor", () => {
    const small = new SparseLineIndex(10);
    small.offsets.push(100);
    expect(splitByAnchors(small, 150, 3)).toEqual([{ startByte: 0, endByte: 150, startLine: 0 }]);
  });
});

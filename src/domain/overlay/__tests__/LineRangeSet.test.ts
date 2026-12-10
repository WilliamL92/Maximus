import { describe, expect, it } from "vitest";
import { LineRangeSet } from "../LineRangeSet";

function setOf(...ranges: Array<[number, number]>): LineRangeSet {
  const set = new LineRangeSet();
  for (const [start, end] of ranges) set.addRange(start, end);
  return set;
}

describe("LineRangeSet", () => {
  it("merges lines added one after the other into one range", () => {
    const set = new LineRangeSet();
    for (let line = 10; line < 15; line++) set.add(line);
    set.add(9);
    expect(set.toArray()).toEqual([[9, 15]]);
    expect(set.size).toBe(6);
    expect(set.rangeCount).toBe(1);
  });

  it("unites overlapping and touching ranges, ignoring empty ones", () => {
    const set = setOf([0, 2], [5, 7], [9, 10]);
    set.addRange(2, 5);
    set.addRange(6, 8);
    set.addRange(4, 4);
    expect(set.toArray()).toEqual([
      [0, 8],
      [9, 10],
    ]);
    expect(set.size).toBe(9);
    expect([set.startAt(1), set.endAt(1)]).toEqual([9, 10]);
  });

  it("answers membership and the first range ending after a line", () => {
    const set = setOf([3, 5], [8, 9]);
    expect([2, 3, 4, 5, 8, 9].map((line) => set.has(line))).toEqual([false, true, true, false, true, false]);
    expect([0, 4, 5, 8, 9].map((line) => set.lowerBound(line))).toEqual([0, 0, 1, 1, 2]);
  });

  it("deletes one line, splitting its range", () => {
    const set = setOf([0, 5]);
    expect(set.delete(2)).toBe(true);
    expect(set.delete(2)).toBe(false);
    expect(set.toArray()).toEqual([
      [0, 2],
      [3, 5],
    ]);
    expect(set.size).toBe(4);
  });

  it("removes a range across several ranges, trimming the ends", () => {
    const set = setOf([0, 3], [5, 6], [8, 12]);
    set.removeRange(2, 10);
    set.removeRange(7, 7);
    expect(set.toArray()).toEqual([
      [0, 2],
      [10, 12],
    ]);
    expect(set.size).toBe(4);
    set.removeRange(0, 2);
    expect(set.toArray()).toEqual([[10, 12]]);
  });

  it("clips the ranges to a window and clears", () => {
    const set = setOf([0, 3], [5, 9]);
    expect(set.clipped(2, 7)).toEqual([
      [2, 3],
      [5, 7],
    ]);
    expect(set.clipped(3, 5)).toEqual([]);
    set.clear();
    expect([set.size, set.rangeCount]).toEqual([0, 0]);
  });
});

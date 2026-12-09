import { describe, expect, it } from "vitest";
import { LineCache } from "../LineCache";

function cacheOf(lines: string[], totalLines = lines.length): LineCache {
  const cache = new LineCache();
  cache.totalLines = totalLines;
  cache.receive(0, lines);
  return cache;
}

function runsOf(cache: LineCache, start: number, end: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  cache.forEachMissingRun(start, end, (from, to) => runs.push([from, to]));
  return runs;
}

describe("LineCache", () => {
  it("knows a cached line's text and length", () => {
    const cache = cacheOf(["ab", "cde"]);
    expect(cache.get(1)).toBe("cde");
    expect(cache.lengthOf(0)).toBe(2);
    expect(cache.lengthOf(5)).toBeNull();
    cache.set(0, "xyz1");
    expect(cache.lengthOf(0)).toBe(4);
  });

  it("asks for each missing run once", () => {
    const cache = cacheOf([], 20);
    cache.receive(3, ["a", "b"]);
    cache.markRequested(8, 10);
    expect(runsOf(cache, 0, 12)).toEqual([
      [0, 3],
      [5, 8],
      [10, 12],
    ]);
    expect(runsOf(cache, 3, 5)).toEqual([]);
  });

  it("asks again for an invalidated or cleared line", () => {
    const cache = cacheOf(["a", "b", "c"]);
    cache.markRequested(3, 4);
    cache.invalidate(1);
    expect(runsOf(cache, 0, 4)).toEqual([[1, 2]]);
    cache.clear();
    expect(runsOf(cache, 0, 4)).toEqual([[0, 4]]);
  });

  it("prunes lines far from the view past 2000 lines, the caret's kept", () => {
    const cache = cacheOf(Array.from({ length: 5000 }, (_, i) => `l${i}`));
    cache.prune(3000, 3010, 10);
    expect(cache.get(10)).toBe("l10");
    expect(cache.get(1999)).toBeUndefined();
    expect(cache.get(2000)).toBe("l2000");
    expect(cache.get(4010)).toBe("l4010");
    expect(cache.get(4011)).toBeUndefined();
  });

  it("keeps a small cache whole", () => {
    const cache = cacheOf(["a", "b"]);
    cache.prune(1000, 1010, -1);
    expect(cache.get(0)).toBe("a");
  });

  it("splits a line on an inserted line break and moves the lines below", () => {
    const cache = cacheOf(["hello world", "next"]);
    const result = cache.splice({ fromLine: 0, fromCol: 5, toLine: 0, toCol: 5, replacement: "\n" });
    expect(result).toEqual({ delta: 1, caret: { line: 1, col: 0 } });
    expect([cache.get(0), cache.get(1), cache.get(2)]).toEqual(["hello", " world", "next"]);
    expect(cache.totalLines).toBe(3);
  });

  it("joins lines when a span across a line break is deleted", () => {
    const cache = cacheOf(["abc", "def", "ghi", "jkl"]);
    const result = cache.splice({ fromLine: 0, fromCol: 2, toLine: 2, toCol: 1, replacement: "" });
    expect(result).toEqual({ delta: -2, caret: { line: 0, col: 2 } });
    expect([cache.get(0), cache.get(1), cache.get(2)]).toEqual(["abhi", "jkl", undefined]);
    expect(cache.totalLines).toBe(2);
  });

  it("replaces within a line without moving the others", () => {
    const cache = cacheOf(["abcdef", "x"]);
    expect(cache.splice({ fromLine: 0, fromCol: 1, toLine: 0, toCol: 9, replacement: "Z" })).toEqual({
      delta: 0,
      caret: { line: 0, col: 2 },
    });
    expect([cache.get(0), cache.get(1)]).toEqual(["aZ", "x"]);
  });

  it("leaves the cache alone when an end of the span is not cached", () => {
    const cache = cacheOf(["a"], 3);
    expect(cache.splice({ fromLine: 0, fromCol: 0, toLine: 2, toCol: 0, replacement: "" })).toBeNull();
    expect(cache.splice({ fromLine: 1, fromCol: 0, toLine: 1, toCol: 0, replacement: "x" })).toBeNull();
    expect(cache.totalLines).toBe(3);
  });
});

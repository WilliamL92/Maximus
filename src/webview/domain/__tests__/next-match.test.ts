import { describe, expect, it } from "vitest";
import { LineCache } from "../LineCache";
import { nextMatch } from "../next-match";
import { fill } from "./cache-fixture";

const word = { needle: "foo", caseSensitive: true, wholeWord: true };
const at = (line: number, col: number) => ({ line, col });

function cacheOf(totalLines: number, start: number, lines: readonly string[]): LineCache {
  const cache = new LineCache();
  cache.totalLines = totalLines;
  fill(cache, start, lines);
  return cache;
}

describe("nextMatch", () => {
  const lines = cacheOf(5, 0, ["foo x foo", "foobar Foo", "", "a foo", "foo"]);

  it("finds the next match after `from`, on its line or below", () => {
    expect(nextMatch(lines, word, at(0, 3), at(0, 0))).toEqual({ kind: "found", line: 0, col: 6 });
    expect(nextMatch(lines, word, at(0, 9), at(0, 0))).toEqual({ kind: "found", line: 3, col: 2 });
  });

  it("goes past the end back to the start, and stops before `until`", () => {
    expect(nextMatch(lines, word, at(4, 3), at(3, 2))).toEqual({ kind: "found", line: 0, col: 0 });
    expect(nextMatch(lines, word, at(4, 3), at(0, 0))).toEqual({ kind: "none" });
    expect(nextMatch(lines, word, at(3, 5), at(4, 1))).toEqual({ kind: "found", line: 4, col: 0 });
    expect(nextMatch(lines, word, at(3, 5), at(4, 0))).toEqual({ kind: "none" });
  });

  it("follows the toggles it is given", () => {
    const anyCase = { needle: "foo", caseSensitive: false, wholeWord: false };
    expect(nextMatch(lines, anyCase, at(0, 9), at(0, 0))).toEqual({ kind: "found", line: 1, col: 0 });
    expect(nextMatch(lines, anyCase, at(1, 1), at(0, 0))).toEqual({ kind: "found", line: 1, col: 7 });
  });

  it("hands over to the host at the first line that is not cached", () => {
    const sparse = cacheOf(100, 10, ["foo", "x"]);
    fill(sparse, 50, ["foo"]);
    expect(nextMatch(sparse, word, at(10, 3), at(10, 0))).toEqual({ kind: "ask", from: at(12, 0) });
    expect(nextMatch(sparse, word, at(50, 3), at(10, 0))).toEqual({ kind: "ask", from: at(51, 0) });
    const gap = cacheOf(100, 0, ["x"]);
    expect(nextMatch(gap, word, at(0, 1), at(0, 0))).toEqual({ kind: "ask", from: at(1, 0) });
  });

  it("asks from the column on a line it could not read", () => {
    const cache = cacheOf(3, 0, ["foo"]);
    expect(nextMatch(cache, word, at(1, 4), at(0, 0))).toEqual({ kind: "ask", from: at(1, 4) });
  });
});

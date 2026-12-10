import { describe, expect, it } from "vitest";
import { charTarget, clampPosition, lineTarget } from "../caret-moves";
import { LineCache } from "../LineCache";
import { fill } from "./cache-fixture";

const lines = new LineCache();
lines.totalLines = 4;
fill(lines, 0, ["abcd", "ef"]);
fill(lines, 3, ["last"]);

describe("caret moves", () => {
  it("keeps a position in the file and in a cached line", () => {
    expect(clampPosition({ line: -2, col: -1 }, lines)).toEqual({ line: 0, col: 0 });
    expect(clampPosition({ line: 1, col: 9 }, lines)).toEqual({ line: 1, col: 2 });
    expect(clampPosition({ line: 9, col: 9 }, lines)).toEqual({ line: 3, col: 4 });
    expect(clampPosition({ line: 2, col: 9 }, lines)).toEqual({ line: 2, col: 9 });
  });

  it("moves by lines at the column aimed for", () => {
    expect(lineTarget(0, 1, 3, lines)).toEqual({ line: 1, col: 2 });
    expect(lineTarget(1, 1, 3, lines)).toEqual({ line: 2, col: 3 });
    expect(lineTarget(1, 10, 3, lines)).toEqual({ line: 3, col: 3 });
    expect(lineTarget(1, -5, 3, lines)).toEqual({ line: 0, col: 3 });
  });

  it("wraps left to the end of the previous line", () => {
    expect(charTarget({ line: 1, col: 0 }, -1, lines)).toEqual({ line: 0, col: 4 });
    expect(charTarget({ line: 3, col: 0 }, -1, lines)).toEqual({ line: 2, col: 0 });
    expect(charTarget({ line: 0, col: 0 }, -1, lines)).toEqual({ line: 0, col: 0 });
    expect(charTarget({ line: 0, col: 2 }, -1, lines)).toEqual({ line: 0, col: 1 });
  });

  it("wraps right to the start of the next line", () => {
    expect(charTarget({ line: 0, col: 4 }, 1, lines)).toEqual({ line: 1, col: 0 });
    expect(charTarget({ line: 0, col: 1 }, 1, lines)).toEqual({ line: 0, col: 2 });
    expect(charTarget({ line: 2, col: 7 }, 1, lines)).toEqual({ line: 2, col: 8 });
    expect(charTarget({ line: 3, col: 4 }, 1, lines)).toEqual({ line: 3, col: 4 });
  });
});

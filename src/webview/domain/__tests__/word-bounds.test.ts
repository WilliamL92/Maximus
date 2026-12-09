import { describe, expect, it } from "vitest";
import { wordAround } from "../word-bounds";

describe("wordAround", () => {
  it("finds the word touching a column", () => {
    expect(wordAround("foo bar_1 baz", 5)).toEqual({ start: 4, end: 9 });
    expect(wordAround("foo bar", 3)).toEqual({ start: 0, end: 3 });
    expect(wordAround("foo bar", 0)).toEqual({ start: 0, end: 3 });
  });

  it("is empty between non-word characters", () => {
    expect(wordAround("a - b", 2)).toEqual({ start: 2, end: 2 });
  });
});

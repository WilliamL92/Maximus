import { describe, expect, it } from "vitest";
import { isLineBound } from "../line-bound-regex";

describe("isLineBound", () => {
  it("accepts patterns whose matches stay inside a line", () => {
    for (const source of ["id=\\d+77 ", "\\b(?:alpha)\\b", "^a.*b$", "[a-z_]+\\.(?<ext>js|ts)", "x(?=y)", "\\S+\\t\\w{2,3}", "[\\]\\-!-~]", "[]"]) {
      expect(isLineBound(source), source).toBe(true);
    }
  });

  it("refuses anything that can reach a line end or look past one", () => {
    for (const source of ["a\\sb", "[^x]+", "[^]", "\\n", "\\r", "\\x0a", "\\u000a", "\\cJ", "\\W", "\\D", "a(?!b)", "(?<=a)b", "(?<!a)b", "(a)\\1", "\\k<n>", "\\012", "a\nb", "[\t]", "[\\t-\\r]", "(?i:a)", "a\\", "[abc"]) {
      expect(isLineBound(source), source).toBe(false);
    }
  });
});

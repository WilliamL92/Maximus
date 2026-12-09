import { describe, expect, it } from "vitest";
import { buildMatcher, InvalidRegexError, workerRegex } from "../matcher";
import { expandReplacement, replaceLine, replacementTemplate } from "../replace-line";

const query = (text: string, flags: Partial<{ isRegex: boolean; caseSensitive: boolean; wholeWord: boolean }> = {}) => ({
  query: text,
  isRegex: false,
  caseSensitive: false,
  wholeWord: false,
  ...flags,
});

describe("buildMatcher", () => {
  it("escapes a literal query and ignores case by default", () => {
    const matcher = buildMatcher(query("foo(bar)"));
    expect(matcher?.source).toBe("foo\\(bar\\)");
    expect(matcher?.flags).toBe("gi");
  });

  it("wraps whole words and keeps case when asked", () => {
    const matcher = buildMatcher(query("a|b", { isRegex: true, wholeWord: true, caseSensitive: true }));
    expect(matcher?.source).toBe("\\b(?:a|b)\\b");
    expect(matcher?.flags).toBe("g");
  });

  it("has nothing to match for an empty or invalid query", () => {
    expect(buildMatcher(query(""))).toBeNull();
    expect(buildMatcher(query("(", { isRegex: true }))).toBeNull();
  });
});

describe("workerRegex", () => {
  it("gives the workers a checked source and flags", () => {
    expect(workerRegex(query("x+", { isRegex: true, wholeWord: true }))).toEqual({ source: "\\b(?:x+)\\b", flags: "gi" });
    expect(workerRegex(query("x+", { isRegex: true, caseSensitive: true }))).toEqual({ source: "x+", flags: "g" });
  });

  it("rejects an invalid pattern with a typed error", () => {
    expect(() => workerRegex(query("(", { isRegex: true }))).toThrow(InvalidRegexError);
    try {
      workerRegex(query("(", { isRegex: true }));
    } catch (error) {
      expect((error as InvalidRegexError).message).toBe(`Invalid regex: ${(error as InvalidRegexError).detail}`);
    }
  });
});

describe("expandReplacement", () => {
  it("fills $$, $&, numbered and named groups like String#replace", () => {
    const line = "id=42 end";
    const out = line.replace(/id=(?<num>\d+)/, (...args: unknown[]) => expandReplacement("[$&|$1|$<num>|$$|$2|$<none>]", args));
    expect(out).toBe("[id=42|42|42|$|$2|] end");
  });

  it("works without named groups", () => {
    expect("ab".replace(/(a)/, (...args: unknown[]) => expandReplacement("<$1$9>", args))).toBe("<a$9>b");
  });
});

describe("replaceLine", () => {
  it("counts and replaces every match of the line", () => {
    const matcher = buildMatcher(query("alpha"));
    expect(matcher).not.toBeNull();
    if (!matcher) return;
    expect(replaceLine("Alpha alpha beta", matcher, "omega")).toEqual({ text: "omega omega beta", count: 2 });
    expect(replaceLine("beta", matcher, "omega")).toEqual({ text: "beta", count: 0 });
  });

  it("keeps a literal replacement's dollars", () => {
    const matcher = buildMatcher(query("end", { caseSensitive: true }));
    if (!matcher) throw new Error("matcher expected");
    expect(replaceLine("the end", matcher, replacementTemplate("$&$1$$", false)).text).toBe("the $&$1$$");
    expect(replacementTemplate("$1", true)).toBe("$1");
  });
});

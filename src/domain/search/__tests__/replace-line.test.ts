import { describe, expect, it } from "vitest";
import { defaultMaxHits } from "../hit-limit";
import { InvalidRegexError, replaceMatcher, workerRegex } from "../matcher";
import { expandReplacement, replacementTemplate } from "../replace-line";

const query = (text: string, flags: Partial<{ isRegex: boolean; caseSensitive: boolean; wholeWord: boolean }> = {}) => ({
  query: text,
  isRegex: false,
  caseSensitive: false,
  wholeWord: false,
  ...flags,
});

describe("replaceMatcher", () => {
  it("escapes a literal query and ignores case by default", () => {
    expect(replaceMatcher(query("foo(bar)"))).toEqual({ source: "foo\\(bar\\)", flags: "gi" });
  });

  it("wraps whole words and keeps case when asked", () => {
    expect(replaceMatcher(query("a|b", { isRegex: true, wholeWord: true, caseSensitive: true }))).toEqual({
      source: "\\b(?:a|b)\\b",
      flags: "g",
    });
  });

  it("has nothing to match for an empty query and rejects an invalid one", () => {
    expect(replaceMatcher(query(""))).toBeNull();
    expect(() => replaceMatcher(query("(", { isRegex: true }))).toThrow(InvalidRegexError);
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

  it("keeps a literal replacement's dollars", () => {
    const template = replacementTemplate("$&$1$$", false);
    expect("the end".replace(/end/, (...args: unknown[]) => expandReplacement(template, args))).toBe("the $&$1$$");
    expect(replacementTemplate("$1", true)).toBe("$1");
  });
});

describe("defaultMaxHits", () => {
  it("takes about an eighth of the memory, within 16 M and 268 M hits", () => {
    expect(defaultMaxHits(0)).toBe(1 << 24);
    expect(defaultMaxHits(16 * 2 ** 30)).toBe(Math.floor((16 * 2 ** 30) / 80));
    expect(defaultMaxHits(2 ** 45)).toBe(1 << 28);
  });
});

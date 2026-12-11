import { describe, expect, it } from "vitest";
import { defaultMaxHits } from "../hit-limit";
import { InvalidRegexError, replaceMatcher, workerRegex } from "../matcher";
import { compileReplacement, replacementTemplate } from "../replace-line";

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

/** The first match of `pattern` in `line` replaced through `template`. */
function fillFirst(line: string, pattern: RegExp, template: string): string {
  const match = pattern.exec(line);
  if (!match) return line;
  return line.slice(0, match.index) + compileReplacement(template)(match) + line.slice(match.index + match[0].length);
}

describe("compileReplacement", () => {
  it("fills $$, $&, numbered and named groups like String#replace", () => {
    expect(fillFirst("id=42 end", /id=(?<num>\d+)/, "[$&|$1|$<num>|$$|$2|$<none>]")).toBe("[id=42|42|42|$|$2|] end");
  });

  it("works without named groups", () => {
    expect(fillFirst("ab", /(a)/, "<$1$9>")).toBe("<a$9>b");
  });

  it("agrees with String#replace on well-formed templates", () => {
    const pattern = /(?<key>\w+)=(\d+)?/;
    for (const template of ["$2=$1", "$&$&", "x$$y", "[$<key>]", "plain", "", "$1$2$"]) {
      for (const line of ["a=1", "id= tail", "x y=22 z"]) expect(fillFirst(line, pattern, template)).toBe(line.replace(pattern, template));
    }
  });

  it("keeps a literal replacement's dollars", () => {
    expect(fillFirst("the end", /end/, replacementTemplate("$&$1$$", false))).toBe("the $&$1$$");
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

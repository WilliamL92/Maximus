import { describe, expect, it } from "vitest";
import { findLiteral, matchesAt } from "../literal-match";

const rule = (needle: string, caseSensitive = true, wholeWord = false) => ({ needle, caseSensitive, wholeWord });

describe("findLiteral", () => {
  it("finds the first match at or after `from`, starting before `to`", () => {
    expect(findLiteral("foo bar foo", rule("foo"), 0)).toBe(0);
    expect(findLiteral("foo bar foo", rule("foo"), 1)).toBe(8);
    expect(findLiteral("foo bar foo", rule("foo"), 1, 8)).toBe(-1);
    expect(findLiteral("foo bar foo", rule("foo"), 1, 9)).toBe(8);
    expect(findLiteral("abc", rule(""), 0)).toBe(-1);
  });

  it("folds ASCII letters only when the case does not matter, as the workers do", () => {
    expect(findLiteral("a FOO b", rule("foo"), 0)).toBe(-1);
    expect(findLiteral("a FOO b", rule("foo", false), 0)).toBe(2);
    expect(findLiteral("ÉTÉ été", rule("été", false), 0)).toBe(4);
  });

  it("takes whole words only, past a candidate turned down", () => {
    const word = rule("ab", true, true);
    expect(findLiteral("abab ab", word, 0)).toBe(5);
    expect(findLiteral("_ab ab_ (ab)", word, 0)).toBe(9);
    expect(findLiteral("x.ab", word, 0)).toBe(2);
    expect(findLiteral("ab", word, 0)).toBe(0);
    // Letters outside ASCII do not make a word, in the workers either.
    expect(findLiteral("éab", word, 0)).toBe(1);
  });
});

describe("matchesAt", () => {
  it("tells whether a match starts right at the column", () => {
    expect(matchesAt("a foo", rule("foo"), 2)).toBe(true);
    expect(matchesAt("a foo", rule("foo"), 1)).toBe(false);
    expect(matchesAt("a foox", rule("foo", true, true), 2)).toBe(false);
    expect(matchesAt("a Foo", rule("foo", false), 2)).toBe(true);
  });
});

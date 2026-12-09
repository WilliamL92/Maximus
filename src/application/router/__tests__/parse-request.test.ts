import { describe, expect, it } from "vitest";
import * as parse from "../parse-request";

const message = (fields: Record<string, unknown>): parse.Message => ({ type: "test", ...fields });

describe("primitive checks", () => {
  it("accepts only objects with a string type as messages", () => {
    expect(parse.isMessage({ type: "save" })).toBe(true);
    expect([null, "save", 4, { type: 1 }, {}].some(parse.isMessage)).toBe(false);
  });

  it("accepts non-negative integers as indexes and integers as request ids", () => {
    expect([0, 7].every(parse.isIndex)).toBe(true);
    expect([-1, 1.5, "2", NaN, Infinity].some(parse.isIndex)).toBe(false);
    expect([-3, 0, 12].every(parse.isRequestId)).toBe(true);
    expect([0.5, "1", null].some(parse.isRequestId)).toBe(false);
  });

  it("bounds text by length", () => {
    expect(parse.isText("abc", 3)).toBe(true);
    expect(parse.isText("abcd", 3)).toBe(false);
    expect(parse.isText(5, 3)).toBe(false);
  });

  it("bounds lines by the line count, or 2^30 while it is small", () => {
    expect(parse.isLine(5, 5)).toBe(true);
    expect(parse.isLine(2 ** 30 - 1, 5)).toBe(true);
    expect(parse.isLine(2 ** 30, 5)).toBe(false);
    expect(parse.isLine(2 ** 31, 2 ** 31)).toBe(true);
    expect(parse.isLine(2 ** 31 + 1, 2 ** 31)).toBe(false);
  });
});

describe("message fields", () => {
  it("reads a line window of at most 2^20 lines", () => {
    expect(parse.lineWindowOf(message({ start: 2, end: 9 }))).toEqual({ start: 2, end: 9 });
    expect(parse.lineWindowOf(message({ start: 9, end: 2 }))).toBeNull();
    expect(parse.lineWindowOf(message({ start: 0, end: 2 ** 20 + 1 }))).toBeNull();
    expect(parse.lineWindowOf(message({ start: "0", end: 2 }))).toBeNull();
  });

  it("reads an ordered range", () => {
    const range = { fromLine: 1, fromCol: 4, toLine: 1, toCol: 4 };
    expect(parse.rangeOf(message(range), 3)).toEqual(range);
    expect(parse.rangeOf(message({ ...range, toCol: 3 }), 3)).toBeNull();
    expect(parse.rangeOf(message({ ...range, toLine: 0 }), 3)).toBeNull();
    expect(parse.rangeOf(message({ ...range, fromCol: -1 }), 3)).toBeNull();
    expect(parse.rangeOf(message({ ...range, fromLine: 2 ** 30 }), 3)).toBeNull();
  });

  it("reads a span of lines", () => {
    expect(parse.spanOf(message({ lineFrom: 3, lineTo: 3 }))).toEqual({ lineFrom: 3, lineTo: 3 });
    expect(parse.spanOf(message({ lineFrom: 3, lineTo: 2 }))).toBeNull();
  });

  it("reads a query, its flags as booleans", () => {
    expect(parse.searchQueryOf(message({ query: "x", isRegex: 1, caseSensitive: "", wholeWord: true }))).toEqual({
      query: "x",
      isRegex: true,
      caseSensitive: false,
      wholeWord: true,
    });
    expect(parse.searchQueryOf(message({ query: "x".repeat(parse.maxQueryLength + 1) }))).toBeNull();
  });

  it("reads a replacement next to its query", () => {
    expect(parse.replaceQueryOf(message({ query: "x", replacement: "y" }))).toEqual({
      query: "x",
      isRegex: false,
      caseSensitive: false,
      wholeWord: false,
      replacement: "y",
    });
    expect(parse.replaceQueryOf(message({ query: "x" }))).toBeNull();
    expect(parse.replaceQueryOf(message({ replacement: "y" }))).toBeNull();
  });
});

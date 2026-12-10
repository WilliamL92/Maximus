import { describe, expect, it } from "vitest";
import { maxQueryLength } from "../../../protocol/WebviewRequest";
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

  it("reads a request id only when it is an integer", () => {
    expect(parse.requestIdOf(message({ requestId: 4 }))).toBe(4);
    expect(parse.requestIdOf(message({ requestId: "4" }))).toBeUndefined();
  });
});

describe("message fields", () => {
  it("reads a line window of at most 2^16 lines", () => {
    expect(parse.lineWindowOf(message({ start: 2, end: 9 }))).toEqual({ start: 2, end: 9 });
    expect(parse.lineWindowOf(message({ start: 9, end: 2 }))).toBeNull();
    expect(parse.lineWindowOf(message({ start: 0, end: 2 ** 16 }))).toEqual({ start: 0, end: 2 ** 16 });
    expect(parse.lineWindowOf(message({ start: 0, end: 2 ** 16 + 1 }))).toBeNull();
    expect(parse.lineWindowOf(message({ start: "0", end: 2 }))).toBeNull();
  });

  it("reads a whole line edit, with what the line held", () => {
    expect(parse.lineEditOf(message({ line: 2, content: "x", prev: "y" }))).toEqual({ line: 2, content: "x", prev: "y" });
    expect(parse.lineEditOf(message({ line: 2, content: "x" }))).toEqual({ line: 2, content: "x", prev: undefined });
    expect(parse.lineEditOf(message({ line: 2, content: "x\ny" }))).toBeNull();
    expect(parse.lineEditOf(message({ line: 2, content: "x", prev: 3 }))).toBeNull();
    expect(parse.lineEditOf(message({ line: -1, content: "x" }))).toBeNull();
    expect(parse.lineEditOf(message({ line: 0, content: "x".repeat(parse.maxEditLength + 1) }))).toBeNull();
  });

  it("reads an ordered range edit and what its ends held", () => {
    const range = { fromLine: 1, fromCol: 4, toLine: 1, toCol: 4 };
    expect(parse.rangeEditOf(message({ ...range, replacement: "\n", expectFrom: "a" }))).toEqual({
      range,
      replacement: "\n",
      expectFrom: "a",
      expectTo: undefined,
    });
    expect(parse.rangeEditOf(message({ ...range, toCol: 3, replacement: "" }))).toBeNull();
    expect(parse.rangeEditOf(message({ ...range, toLine: 0, replacement: "" }))).toBeNull();
    expect(parse.rangeEditOf(message({ ...range, fromCol: -1, replacement: "" }))).toBeNull();
    expect(parse.rangeEditOf(message({ ...range, fromLine: 2 ** 53, replacement: "" }))).toBeNull();
    expect(parse.rangeEditOf(message({ ...range }))).toBeNull();
    expect(parse.rangeEditOf(message({ ...range, replacement: "", expectTo: 1 }))).toBeNull();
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
    expect(parse.searchQueryOf(message({ query: "x".repeat(maxQueryLength + 1) }))).toBeNull();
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
    expect(parse.replaceQueryOf(message({ query: "", replacement: "y" }))).toBeNull();
  });

  it("reads a Ctrl+D search: one line of text, from and until where", () => {
    const find = { query: "ab", caseSensitive: 1, wholeWord: "", fromLine: 2, fromCol: 5, untilLine: 0, untilCol: 0 };
    expect(parse.findNextOf(message(find))).toEqual({ query: "ab", caseSensitive: true, wholeWord: false, from: { line: 2, col: 5 }, until: { line: 0, col: 0 } });
    expect(parse.findNextOf(message({ ...find, query: "" }))).toBeNull();
    expect(parse.findNextOf(message({ ...find, query: "a\nb" }))).toBeNull();
    expect(parse.findNextOf(message({ ...find, query: "x".repeat(maxQueryLength + 1) }))).toBeNull();
    for (const field of ["fromLine", "fromCol", "untilLine", "untilCol"]) {
      expect(parse.findNextOf(message({ ...find, [field]: -1 }))).toBeNull();
      expect(parse.findNextOf(message({ ...find, [field]: "1" }))).toBeNull();
    }
  });
});

describe("copyOf", () => {
  const span = (fromLine: number, fromCol: number, toLine: number, toCol: number) => ({ fromLine, fromCol, toLine, toCol });

  it("takes spans in file order, whole lines only when asked in so many words", () => {
    const spans = [span(0, 1, 2, 0), span(2, 0, 2, Number.MAX_SAFE_INTEGER)];
    expect(parse.copyOf(message({ spans, wholeLines: true }))).toEqual({ spans, wholeLines: true });
    expect(parse.copyOf(message({ spans, wholeLines: "yes" }))).toEqual({ spans, wholeLines: false });
  });

  it("refuses no span, too many, a malformed one, one backwards and spans out of order", () => {
    const refused = [
      [],
      Array.from({ length: (1 << 16) + 1 }, () => span(0, 0, 0, 0)),
      [null],
      [{ fromLine: 0, fromCol: 0, toLine: 1 }],
      [span(0, -1, 0, 2)],
      [span(3, 0, 2, 0)],
      [span(1, 4, 1, 2)],
      [span(2, 0, 2, 1), span(1, 0, 1, 1)],
    ];
    for (const spans of refused) expect(parse.copyOf(message({ spans }))).toBeNull();
    expect(parse.copyOf(message({ spans: "0-1" }))).toBeNull();
  });
});

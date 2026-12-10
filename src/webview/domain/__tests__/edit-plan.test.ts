import { describe, expect, it } from "vitest";
import { planDelete, planInsert } from "../edit-plan";
import { LineCache } from "../LineCache";
import { fill } from "./cache-fixture";

const lines = new LineCache();
lines.totalLines = 6;
fill(lines, 0, ["abc", "de"]);
fill(lines, 4, ["xy"]);

const selection = { fromLine: 0, fromCol: 1, toLine: 1, toCol: 1 };

describe("planInsert", () => {
  it("types into the caret's line", () => {
    expect(planInsert("Z", { line: 0, col: 1 }, null, lines)).toEqual({
      kind: "line",
      line: 0,
      content: "aZbc",
      prev: "abc",
      caretCol: 2,
    });
  });

  it("sends a line break or a replaced selection as a range edit", () => {
    expect(planInsert("\n", { line: 1, col: 2 }, null, lines)).toEqual({
      kind: "range",
      edit: { fromLine: 1, fromCol: 2, toLine: 1, toCol: 2, replacement: "\n" },
    });
    expect(planInsert("Q", { line: 1, col: 1 }, selection, lines)).toEqual({
      kind: "range",
      edit: { ...selection, replacement: "Q" },
    });
  });

  it("fetches an uncached line first", () => {
    expect(planInsert("Z", { line: 3, col: 0 }, null, lines)).toEqual({ kind: "fetch", start: 3, end: 4 });
  });
});

describe("planDelete", () => {
  it("deletes a selection", () => {
    expect(planDelete("forward", { line: 1, col: 1 }, selection, lines)).toEqual({
      kind: "range",
      edit: { ...selection, replacement: "" },
    });
  });

  it("deletes a character on the caret's line", () => {
    expect(planDelete("backward", { line: 0, col: 2 }, null, lines)).toEqual({
      kind: "line",
      line: 0,
      content: "ac",
      prev: "abc",
      caretCol: 1,
    });
    expect(planDelete("forward", { line: 0, col: 0 }, null, lines)).toEqual({
      kind: "line",
      line: 0,
      content: "bc",
      prev: "abc",
      caretCol: null,
    });
  });

  it("joins a line with its neighbor at a line break", () => {
    expect(planDelete("backward", { line: 1, col: 0 }, null, lines)).toEqual({
      kind: "range",
      edit: { fromLine: 0, fromCol: 3, toLine: 1, toCol: 0, replacement: "" },
    });
    expect(planDelete("forward", { line: 0, col: 3 }, null, lines)).toEqual({
      kind: "range",
      edit: { fromLine: 0, fromCol: 3, toLine: 1, toCol: 0, replacement: "" },
    });
  });

  it("does nothing at the ends of the file", () => {
    expect(planDelete("backward", { line: 0, col: 0 }, null, lines)).toEqual({ kind: "none" });
    const last = new LineCache();
    last.totalLines = 1;
    fill(last, 0, ["only"]);
    expect(planDelete("forward", { line: 0, col: 4 }, null, last)).toEqual({ kind: "none" });
  });

  it("fetches the lines it needs first", () => {
    expect(planDelete("backward", { line: 2, col: 1 }, null, lines)).toEqual({ kind: "fetch", start: 2, end: 3 });
    expect(planDelete("backward", { line: 4, col: 0 }, null, lines)).toEqual({ kind: "fetch", start: 3, end: 4 });
    expect(planDelete("forward", { line: 1, col: 2 }, null, lines)).toEqual({ kind: "fetch", start: 2, end: 3 });
  });
});

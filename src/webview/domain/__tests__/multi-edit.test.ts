import { describe, expect, it } from "vitest";
import { LineCache } from "../LineCache";
import { planMultiEdit } from "../multi-edit";
import { fill } from "./cache-fixture";

const caret = (line: number, col: number) => ({ fromLine: line, fromCol: col, toLine: line, toCol: col });
const span = (fromLine: number, fromCol: number, toLine: number, toCol: number) => ({ fromLine, fromCol, toLine, toCol });
const edit = (from: [number, number], to: [number, number], replacement = "") => ({ ...span(...from, ...to), replacement });
const at = (line: number, col: number) => ({ line, col });

function cacheOf(lines: readonly string[], totalLines = lines.length): LineCache {
  const cache = new LineCache();
  cache.totalLines = totalLines;
  fill(cache, 0, lines);
  return cache;
}

describe("planMultiEdit", () => {
  it("types at every caret, from the bottom up", () => {
    expect(planMultiEdit([caret(0, 1), caret(1, 2)], { insert: "X" }, cacheOf(["abc", "def"]))).toEqual({
      kind: "edits",
      edits: [edit([1, 2], [1, 2], "X"), edit([0, 1], [0, 1], "X")],
      carets: [at(0, 2), at(1, 3)],
    });
  });

  it("moves a caret along with the text an edit before it on its line changed", () => {
    const plan = planMultiEdit([span(0, 0, 0, 3), span(0, 4, 0, 7)], { insert: "x" }, cacheOf(["foo foo"]));
    expect(plan).toEqual({ kind: "edits", edits: [edit([0, 4], [0, 7], "x"), edit([0, 0], [0, 3], "x")], carets: [at(0, 1), at(0, 3)] });
  });

  it("moves the carets below a line break down", () => {
    const plan = planMultiEdit([caret(0, 1), caret(0, 3)], { insert: "\n" }, cacheOf(["abcd"]));
    expect(plan).toMatchObject({ kind: "edits", carets: [at(1, 0), at(2, 0)] });
  });

  it("joins lines on Backspace at their start, and Delete at their end", () => {
    const lines = cacheOf(["ab", "cd", "ef"]);
    expect(planMultiEdit([caret(1, 0), caret(2, 0)], { remove: "backward" }, lines)).toEqual({
      kind: "edits",
      edits: [edit([1, 2], [2, 0]), edit([0, 2], [1, 0])],
      carets: [at(0, 2), at(0, 4)],
    });
    expect(planMultiEdit([caret(0, 2), caret(1, 1)], { remove: "forward" }, lines)).toEqual({
      kind: "edits",
      edits: [edit([1, 1], [1, 2]), edit([0, 2], [1, 0])],
      carets: [at(0, 2), at(0, 3)],
    });
  });

  it("leaves a caret with nothing to delete where it is", () => {
    const lines = cacheOf(["ab", "cd"]);
    expect(planMultiEdit([caret(0, 0), caret(1, 1)], { remove: "backward" }, lines)).toEqual({
      kind: "edits",
      edits: [edit([1, 0], [1, 1])],
      carets: [at(0, 0), at(1, 0)],
    });
    expect(planMultiEdit([caret(0, 1), caret(1, 2)], { remove: "forward" }, lines)).toEqual({
      kind: "edits",
      edits: [edit([0, 1], [0, 2])],
      carets: [at(0, 1), at(1, 2)],
    });
  });

  it("deletes the selections, carets that meet landing together", () => {
    expect(planMultiEdit([span(0, 1, 1, 1), caret(2, 0)], { remove: "forward" }, cacheOf(["ab", "cd", "ef"]))).toEqual({
      kind: "edits",
      edits: [edit([2, 0], [2, 1]), edit([0, 1], [1, 1])],
      carets: [at(0, 1), at(1, 0)],
    });
    expect(planMultiEdit([caret(0, 1), caret(0, 2)], { remove: "backward" }, cacheOf(["abc"]))).toMatchObject({ carets: [at(0, 0), at(0, 0)] });
  });

  it("makes one edit of deletions that overlap", () => {
    const plan = planMultiEdit([span(0, 0, 0, 2), span(0, 1, 0, 3)], { insert: "" }, cacheOf(["abcd"]));
    expect(plan).toEqual({ kind: "edits", edits: [edit([0, 0], [0, 3])], carets: [at(0, 0), at(0, 0)] });
  });

  it("keeps the columns inside their lines", () => {
    expect(planMultiEdit([caret(0, 9), caret(1, 0)], { insert: "!" }, cacheOf(["ab", "c"]))).toMatchObject({
      edits: [edit([1, 0], [1, 0], "!"), edit([0, 2], [0, 2], "!")],
    });
  });

  it("asks for every line it needs and is missing", () => {
    const lines = cacheOf(["ab", "cd"], 10);
    expect(planMultiEdit([caret(1, 2), caret(5, 0)], { remove: "forward" }, lines)).toEqual({ kind: "fetch", lines: [2, 5] });
    expect(planMultiEdit([caret(0, 0), span(1, 0, 7, 0)], { insert: "x" }, lines)).toEqual({ kind: "fetch", lines: [7] });
  });
});

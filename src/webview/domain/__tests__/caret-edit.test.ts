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

describe("a paste at several carets", () => {
  it("gives each caret its own text", () => {
    expect(planMultiEdit([caret(1, 1), caret(0, 0)], { insertEach: ["B", "A\n"] }, cacheOf(["ab", "cd"]))).toEqual({
      kind: "edits",
      edits: [edit([1, 1], [1, 1], "B"), edit([0, 0], [0, 0], "A\n")],
      carets: [at(2, 2), at(1, 0)],
    });
  });

  it("puts a line above the line of each caret selecting nothing, the caret moving down with its line", () => {
    const plan = planMultiEdit([caret(0, 1), caret(2, 2), span(1, 0, 1, 1)], { insertAbove: "new\n" }, cacheOf(["ab", "cd", "ef"]));
    expect(plan).toEqual({
      kind: "edits",
      edits: [edit([2, 0], [2, 0], "new\n"), edit([1, 0], [1, 1], "new\n"), edit([0, 0], [0, 0], "new\n")],
      carets: [at(1, 1), at(5, 2), at(3, 0)],
    });
  });
});

describe("a cut at several carets", () => {
  it("deletes the selections, and the whole line of a caret selecting nothing", () => {
    const plan = planMultiEdit([caret(0, 1), span(2, 0, 2, 1)], { cut: true }, cacheOf(["ab", "cd", "ef", "gh"]));
    expect(plan).toEqual({ kind: "edits", edits: [edit([2, 0], [2, 1]), edit([0, 0], [1, 0])], carets: [at(0, 0), at(1, 0)] });
  });

  it("cuts the last line with the line feed before it, and a lone line's text", () => {
    expect(planMultiEdit([caret(2, 1)], { cut: true }, cacheOf(["ab", "cd", "ef"]))).toEqual({
      kind: "edits",
      edits: [edit([1, 2], [2, 2])],
      carets: [at(1, 2)],
    });
    expect(planMultiEdit([caret(0, 1)], { cut: true }, cacheOf(["ab"]))).toEqual({ kind: "edits", edits: [edit([0, 0], [0, 2])], carets: [at(0, 0)] });
    expect(planMultiEdit([caret(0, 0)], { cut: true }, cacheOf([""]))).toEqual({ kind: "edits", edits: [], carets: [at(0, 0)] });
  });

  it("makes one deletion of two lines next to each other, the last one included", () => {
    const plan = planMultiEdit([caret(1, 0), caret(2, 0)], { cut: true }, cacheOf(["ab", "cd", "ef"]));
    expect(plan).toEqual({ kind: "edits", edits: [edit([1, 0], [2, 2])], carets: [at(1, 0), at(1, 0)] });
  });

  it("asks for the line above the last line when it is not cached", () => {
    const lines = cacheOf(["ab"], 3);
    lines.set(2, "ef");
    expect(planMultiEdit([caret(0, 0), caret(2, 1)], { cut: true }, lines)).toEqual({ kind: "fetch", lines: [1] });
  });
});

import { describe, expect, it } from "vitest";
import { blocksOf, maxIndentLines, planIndent, shiftedPosition, shiftLine } from "../indent-lines";

const span = (fromLine: number, fromCol: number, toLine: number, toCol: number) => ({ fromLine, fromCol, toLine, toCol });
const out = { direction: "out" as const, tabSize: 4, cutMark: " [cut]" };
const holding = (lines: ReadonlyArray<string | undefined>) => ({ get: (line: number) => lines[line] });

describe("indent-lines", () => {
  it("takes the lines the spans touch, but a last line reached only at its start", () => {
    expect(blocksOf([span(5, 2, 7, 0), span(0, 1, 0, 1), span(1, 0, 2, 3), span(7, 1, 9, 2)])).toEqual([
      { first: 0, last: 2 },
      { first: 5, last: 9 },
    ]);
  });

  it("puts a tab before a line, or takes one indentation step away", () => {
    expect([shiftLine("a", "in", 4), shiftLine("", "in", 4)]).toEqual(["\ta", ""]);
    const lines = ["\t\ta", "      a", "    a", "  \ta", "a"];
    expect(lines.map((text) => shiftLine(text, "out", 4))).toEqual(["\ta", "    a", "a", "\ta", "a"]);
  });

  it("moves the runs between cut lines, each as one edit", () => {
    const lines = ["\ta", "b", "\tc [cut]", "\td", "e"];
    expect(planIndent([span(0, 0, 4, 1)], out, holding(lines))).toEqual({
      kind: "edits",
      blocks: [
        { first: 0, before: ["\ta", "b"], after: ["a", "b"] },
        { first: 3, before: ["\td", "e"], after: ["d", "e"] },
      ],
    });
  });

  it("asks for the lines it lacks, and leaves alone what has nothing to move or is too large", () => {
    expect(planIndent([span(0, 0, 3, 0)], out, holding(["\tx", undefined, "\tx"]))).toEqual({ kind: "fetch", blocks: [{ first: 0, last: 2 }] });
    expect(planIndent([span(0, 0, 0, 0)], out, holding(["x"]))).toEqual({ kind: "none" });
    expect(planIndent([span(0, 0, maxIndentLines, 1)], out, { get: () => "\tx" })).toEqual({ kind: "none" });
  });

  it("moves a position with its text, and keeps one at a line's start there", () => {
    const outdented = [{ first: 2, before: ["\t\tab"], after: ["\tab"] }];
    const positions = [3, 1, 0].map((col) => shiftedPosition({ line: 2, col }, outdented));
    expect(positions).toEqual([2, 0, 0].map((col) => ({ line: 2, col })));
    expect(shiftedPosition({ line: 3, col: 3 }, outdented)).toEqual({ line: 3, col: 3 });
    const indented = [{ first: 0, before: ["a"], after: ["\ta"] }];
    expect([0, 1].map((col) => shiftedPosition({ line: 0, col }, indented))).toEqual([0, 2].map((col) => ({ line: 0, col })));
  });
});

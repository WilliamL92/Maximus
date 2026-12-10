import { describe, expect, it } from "vitest";
import { Caret } from "../Caret";
import { LineCache } from "../LineCache";
import { fill } from "./cache-fixture";

function spansOf(caret: Caret, start: number, end: number, lines: LineCache): Array<[number, number, number]> {
  const spans: Array<[number, number, number]> = [];
  caret.forEachSelectedSpan(start, end, lines, (line, from, to) => spans.push([line, from, to]));
  return spans;
}

const lines = new LineCache();
lines.totalLines = 10;
fill(lines, 0, ["abcd", "", "xyz"]);

describe("Caret", () => {
  it("moves without a selection and keeps the column aimed for", () => {
    const caret = new Caret();
    caret.moveHead({ line: 2, col: 5 }, false, false);
    expect(caret.preferCol).toBe(5);
    caret.moveHead({ line: 3, col: 1 }, false, true);
    expect([caret.head, caret.anchor, caret.preferCol]).toEqual([{ line: 3, col: 1 }, null, 5]);
    expect(caret.range()).toBeNull();
  });

  it("anchors a selection where the caret was", () => {
    const caret = new Caret();
    caret.moveHead({ line: 1, col: 2 }, false, false);
    caret.moveHead({ line: 0, col: 1 }, true, false);
    caret.moveHead({ line: 0, col: 3 }, true, false);
    expect(caret.anchor).toEqual({ line: 1, col: 2 });
    expect(caret.range()).toEqual({ fromLine: 0, fromCol: 3, toLine: 1, toCol: 2 });
    caret.moveHead({ line: 4, col: 0 }, true, false);
    expect(caret.range()).toEqual({ fromLine: 1, fromCol: 2, toLine: 4, toCol: 0 });
    caret.moveHead({ line: 0, col: 0 }, false, false);
    expect(caret.anchor).toBeNull();
  });

  it("anchors at the target when there was no caret yet", () => {
    const caret = new Caret();
    caret.moveHead({ line: 2, col: 2 }, true, false);
    expect(caret.anchor).toEqual({ line: 2, col: 2 });
    expect(caret.range()).toBeNull();
  });

  it("visits nothing without a selection", () => {
    const caret = new Caret();
    caret.head = { line: 0, col: 0 };
    expect(spansOf(caret, 0, 10, lines)).toEqual([]);
  });

  it("covers the line breaks inside a selection", () => {
    const caret = new Caret();
    caret.anchor = { line: 3, col: 1 };
    caret.head = { line: 0, col: 2 };
    expect(spansOf(caret, 0, 10, lines)).toEqual([
      [0, 2, 6],
      [1, 0, 2],
      [2, 0, 5],
      [3, 0, 1],
    ]);
  });

  it("clips the selection to the drawn lines", () => {
    const caret = new Caret();
    caret.anchor = { line: 0, col: 0 };
    caret.head = { line: 8, col: 3 };
    expect(spansOf(caret, 2, 4, lines).map(([line]) => line)).toEqual([2, 3]);
  });

  it("still marks an empty selection on its line", () => {
    const caret = new Caret();
    caret.anchor = { line: 2, col: 1 };
    caret.head = { line: 2, col: 1 };
    expect(spansOf(caret, 0, 10, lines)).toEqual([[2, 1, 1]]);
  });

  it("skips a line the selection starts past the end of", () => {
    const caret = new Caret();
    caret.anchor = { line: 1, col: 4 };
    caret.head = { line: 2, col: 1 };
    expect(spansOf(caret, 0, 10, lines)).toEqual([[2, 0, 1]]);
  });
});

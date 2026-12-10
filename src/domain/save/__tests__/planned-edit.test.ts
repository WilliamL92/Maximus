import { describe, expect, it } from "vitest";
import { PlannedEdit, canWriteInPlace, checkedPlan, countLineFeeds, insertedText, shiftsOf } from "../planned-edit";

const bytes = (text: string) => new TextEncoder().encode(text);

interface Extra {
  removed?: number;
  added?: number;
  patch?: boolean;
}

function planned(start: number, end: number, text: string, extra: Extra = {}): PlannedEdit {
  const { removed = 0, added = 0, patch = false } = extra;
  return { start, end, data: bytes(text), removedLines: removed, addedLines: added, patch };
}

describe("checkedPlan", () => {
  it("sorts by offset, an insertion before a rewrite at the same offset", () => {
    const rewrite = planned(10, 14, "x\n");
    const insertion = planned(10, 10, "new\n");
    const first = planned(0, 3, "ab\n");
    expect(checkedPlan([rewrite, insertion, first], 20)).toEqual([first, insertion, rewrite]);
  });

  it("refuses overlapping or out of bounds ranges", () => {
    expect(() => checkedPlan([planned(0, 5, ""), planned(4, 6, "")], 20)).toThrow("inconsistent edit plan");
    expect(() => checkedPlan([planned(15, 21, "")], 20)).toThrow("out of bounds");
    expect(() => checkedPlan([planned(-1, 2, "")], 20)).toThrow("out of bounds");
  });
});

describe("canWriteInPlace", () => {
  it("holds only for line texts of the same byte length", () => {
    expect(canWriteInPlace([])).toBe(false);
    expect(canWriteInPlace([planned(0, 3, "abc", { patch: true })])).toBe(true);
    expect(canWriteInPlace([planned(0, 2, "é", { patch: true })])).toBe(true);
    expect(canWriteInPlace([planned(0, 3, "ab", { patch: true })])).toBe(false);
    expect(canWriteInPlace([planned(0, 3, "abc")])).toBe(false);
    expect(canWriteInPlace([planned(0, 3, "a\nb", { removed: 0, added: 1, patch: true })])).toBe(false);
  });
});

describe("shiftsOf", () => {
  it("reports how each edit moves bytes and lines, skipping neutral ones", () => {
    const edits = [planned(0, 3, "abc"), planned(5, 9, "x", { removed: 1, added: 0 }), planned(12, 12, "y\ny\n", { removed: 0, added: 2 })];
    expect(shiftsOf(edits, 100)).toEqual({
      shifts: [
        { start: 5, end: 9, deltaBytes: -3, deltaLines: -1 },
        { start: 12, end: 12, deltaBytes: 4, deltaLines: 2 },
      ],
      expectedSize: 101,
    });
  });
});

describe("countLineFeeds and insertedText", () => {
  it("counts line feeds", () => {
    expect([countLineFeeds(bytes("")), countLineFeeds(bytes("a\nb\r\n\n"))]).toEqual([0, 3]);
  });

  it("ends inserted lines with the neighbour's terminator", () => {
    expect(insertedText(["a", "b"], "\r\n", { bareLast: false, lastSurvives: true })).toBe("a\r\nb\r\n");
  });

  it("gives a bare last line its terminator, and leaves the new last one bare", () => {
    expect(insertedText(["a", "b"], "\n", { bareLast: true, lastSurvives: true })).toBe("\na\nb");
    expect(insertedText(["a", "b"], "\n", { bareLast: true, lastSurvives: false })).toBe("a\nb");
  });
});

import { describe, expect, it } from "vitest";
import { insertedLinesText, keepsLineFeeds, orderEdits, patchedLineText, shiftsOf } from "../byte-edits";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("orderEdits", () => {
  it("sorts by offset, an insertion before a rewrite at the same offset", () => {
    const rewrite = { origStart: 10, origEnd: 14, replacement: bytes("x\n") };
    const insertion = { origStart: 10, origEnd: 10, replacement: bytes("new\n") };
    const first = { origStart: 0, origEnd: 3, replacement: bytes("ab\n") };
    expect(orderEdits([rewrite, insertion, first])).toEqual([first, insertion, rewrite]);
  });
});

describe("shiftsOf", () => {
  it("reports where the bytes after an edit move, skipping same-size edits", () => {
    const edits = [
      { origStart: 0, origEnd: 3, replacement: bytes("abc") },
      { origStart: 5, origEnd: 9, replacement: bytes("x") },
      { origStart: 12, origEnd: 12, replacement: bytes("yy") },
    ];
    expect(shiftsOf(edits)).toEqual([
      { fromOffset: 9, deltaBytes: -3 },
      { fromOffset: 12, deltaBytes: 2 },
    ]);
  });

  it("counts bytes, not characters", () => {
    expect(shiftsOf([{ origStart: 0, origEnd: 1, replacement: bytes("é") }])).toEqual([{ fromOffset: 1, deltaBytes: 1 }]);
  });
});

describe("keepsLineFeeds", () => {
  it("holds for rewritten lines only", () => {
    expect(keepsLineFeeds({ patches: [[1, "a"]], insertions: [], deletions: [] })).toBe(true);
    expect(keepsLineFeeds({ patches: [[1, "a\nb"]], insertions: [], deletions: [] })).toBe(false);
    expect(keepsLineFeeds({ patches: [], insertions: [[1, ["x"]]], deletions: [] })).toBe(false);
    expect(keepsLineFeeds({ patches: [], insertions: [], deletions: [3] })).toBe(false);
  });
});

describe("line text", () => {
  it("ends lines with a line feed, except a bare last line", () => {
    expect(patchedLineText("a", false)).toBe("a\n");
    expect(patchedLineText("a", true)).toBe("a");
    expect(insertedLinesText(["x", "y"])).toBe("x\ny\n");
    expect(insertedLinesText([])).toBe("");
  });
});

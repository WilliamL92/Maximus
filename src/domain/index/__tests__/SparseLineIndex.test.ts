import { describe, expect, it } from "vitest";
import { mergeLineStarts } from "../merge-line-starts";
import { patchSparseIndex } from "../patch-sparse-index";
import { SparseLineIndex } from "../SparseLineIndex";

/** Line starts of `text`: one entry per line feed, as a worker reports them. */
function lineStartsOf(text: string): Float64Array {
  const starts: number[] = [];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return Float64Array.from(starts);
}

function indexOf(text: string, step: number, cut = text.length): SparseLineIndex {
  const index = new SparseLineIndex(step);
  const first = lineStartsOf(text.slice(0, cut));
  const second = lineStartsOf(text.slice(cut)).map((offset) => offset + cut);
  const segments = [
    { count: first.length, lineStarts: first },
    { count: second.length, lineStarts: second },
  ];
  mergeLineStarts(index, segments, text.charCodeAt(text.length - 1), text.length);
  return index;
}

const tenLines = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n") + "\n";

describe("mergeLineStarts", () => {
  it("keeps one anchor per step lines, across segments", () => {
    const index = indexOf(tenLines, 3, 20);
    expect(index.totalLines).toBe(10);
    expect(index.hasTrailingLine).toBe(false);
    expect(index.offsets).toEqual([0, tenLines.indexOf("line 3"), tenLines.indexOf("line 6"), tenLines.indexOf("line 9")]);
    expect(index.eofOffset).toBe(tenLines.length);
  });

  it("counts a last line without a line feed", () => {
    const index = indexOf("a\nb\nc", 2);
    expect(index.totalLines).toBe(3);
    expect(index.hasTrailingLine).toBe(true);
    expect(index.offsets).toEqual([0, 4]);
  });
});

describe("SparseLineIndex.anchorOf", () => {
  const index = indexOf(tenLines, 3);

  it("starts from the nearest anchor at or before the line", () => {
    expect(index.anchorOf(7)).toEqual({ offset: tenLines.indexOf("line 6"), skipLines: 1 });
    expect(index.anchorOf(6)).toEqual({ offset: tenLines.indexOf("line 6"), skipLines: 0 });
  });

  it("clamps to the start and to the end of the file", () => {
    expect(index.anchorOf(-4)).toEqual({ offset: 0, skipLines: 0 });
    expect(index.anchorOf(10)).toEqual({ offset: tenLines.length, skipLines: 0 });
  });

  it("forgets everything on reset", () => {
    const fresh = indexOf(tenLines, 3);
    fresh.reset();
    expect(fresh.offsets).toEqual([0]);
    expect([fresh.totalLines, fresh.totalBytes, fresh.eofOffset, fresh.hasTrailingLine]).toEqual([0, 0, 0, false]);
  });
});

describe("patchSparseIndex", () => {
  it("moves every anchor after each shift by the shifts before it", () => {
    const index = indexOf(tenLines, 3);
    const [, a3, a6, a9] = index.offsets;
    patchSparseIndex(index, [
      { fromOffset: a6, deltaBytes: -2 },
      { fromOffset: 7, deltaBytes: 5 },
    ]);
    expect(index.offsets).toEqual([0, a3 + 5, a6 + 3, a9 + 3]);
    expect(index.eofOffset).toBe(tenLines.length + 3);
  });

  it("applies shifts past the last anchor to the end of the file only", () => {
    const index = indexOf(tenLines, 3);
    const before = [...index.offsets];
    patchSparseIndex(index, [{ fromOffset: tenLines.length - 1, deltaBytes: 4 }]);
    expect(index.offsets).toEqual(before);
    expect(index.eofOffset).toBe(tenLines.length + 4);
  });

  it("does nothing without shifts", () => {
    const index = indexOf(tenLines, 3);
    patchSparseIndex(index, []);
    expect(index.eofOffset).toBe(tenLines.length);
  });
});

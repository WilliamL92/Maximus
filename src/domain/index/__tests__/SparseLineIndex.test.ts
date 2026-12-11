import { describe, expect, it } from "vitest";
import { sanitizeStep } from "../sanitize-step";
import { SparseLineIndex } from "../SparseLineIndex";
import { fixedLines, indexOf } from "./index-fixture";

const text = fixedLines(100);

describe("mergeAnchors", () => {
  it("keeps one anchor every step lines of each share", () => {
    const index = indexOf(text, 16, 5 * 40 + 2);
    expect(Array.from(index.anchorLines)).toEqual([0, 16, 32, 56, 72, 88]);
    expect(Array.from(index.anchorOffsets)).toEqual([0, 80, 160, 280, 360, 440]);
    expect([index.totalLines, index.totalBytes, index.eofOffset, index.hasTrailingLine]).toEqual([100, 500, 500, false]);
  });

  it("counts a last line without a line feed", () => {
    const index = indexOf("a\nb\nc", 16);
    expect([index.totalLines, index.hasTrailingLine]).toEqual([3, true]);
  });

  it("puts no anchor on a line feed that ends the file", () => {
    const index = indexOf(fixedLines(16), 16);
    expect(Array.from(index.anchorLines)).toEqual([0]);
    expect(index.totalLines).toBe(16);
  });
});

describe("SparseLineIndex", () => {
  const index = indexOf(text, 16);

  it("starts from the nearest anchor at or before the line", () => {
    expect(index.anchorOf(37)).toEqual({ offset: 160, skipLines: 5 });
    expect(index.anchorOf(32)).toEqual({ offset: 160, skipLines: 0 });
    expect(index.anchorIndexForOffset(159)).toBe(1);
    expect(index.anchorIndexForOffset(160)).toBe(2);
  });

  it("starts from a hint closer than the anchor", () => {
    expect(index.anchorOf(37, { line: 35, offset: 175 })).toEqual({ offset: 175, skipLines: 2 });
    expect(index.anchorOf(37, { line: 38, offset: 190 })).toEqual({ offset: 160, skipLines: 5 });
    expect(index.anchorOf(37, { line: 20, offset: 100 })).toEqual({ offset: 160, skipLines: 5 });
  });

  it("clamps to the start and to the end of the file", () => {
    expect(index.anchorOf(-4)).toEqual({ offset: 0, skipLines: 0 });
    expect(index.anchorOf(100)).toEqual({ offset: 500, skipLines: 0 });
  });

  it("forgets everything on reset and tells each change apart", () => {
    const fresh = indexOf(text, 16);
    const generation = fresh.generation;
    fresh.reset();
    expect([Array.from(fresh.anchorLines), Array.from(fresh.anchorOffsets)]).toEqual([[0], [0]]);
    expect([fresh.totalLines, fresh.totalBytes, fresh.eofOffset, fresh.hasTrailingLine]).toEqual([0, 0, 0, false]);
    expect(fresh.generation).toBe(generation + 1);
  });
});

describe("sanitizeStep", () => {
  it("keeps the step a whole number in range", () => {
    expect(new SparseLineIndex(1000).step).toBe(1000);
    expect([sanitizeStep(0), sanitizeStep(-5), sanitizeStep(20.7), sanitizeStep(1e9)]).toEqual([16, 16, 20, 1_000_000]);
    expect([sanitizeStep("100"), sanitizeStep(Number.NaN), sanitizeStep(Infinity), sanitizeStep(undefined)]).toEqual([1000, 1000, 1000, 1000]);
  });
});

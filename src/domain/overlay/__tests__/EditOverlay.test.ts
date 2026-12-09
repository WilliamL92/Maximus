import { describe, expect, it } from "vitest";
import { EditOverlay } from "../EditOverlay";

describe("EditOverlay", () => {
  it("starts clean and dirties on any edit", () => {
    const overlay = new EditOverlay();
    expect(overlay.isDirty()).toBe(false);
    expect(overlay.hasOnlyPatches()).toBe(false);
    overlay.setLine(2, "two");
    expect(overlay.isDirty()).toBe(true);
    expect(overlay.hasOnlyPatches()).toBe(true);
    overlay.insertAt(1, 0, ["new"]);
    expect(overlay.hasOnlyPatches()).toBe(false);
  });

  it("applies patches, deletions and insertions to read lines", () => {
    const overlay = new EditOverlay();
    overlay.setLine(1, "ONE");
    overlay.deleteLine(2);
    overlay.insertAt(2, 0, ["before two"]);
    expect(overlay.applyToRange(0, ["zero", "one", "two", "three"])).toEqual(["zero", "ONE", "before two", "three"]);
    expect(overlay.virtualLineCount(4)).toBe(4);
  });

  it("deleting a line drops its patch, rewriting it undeletes it", () => {
    const overlay = new EditOverlay();
    overlay.setLine(3, "x");
    overlay.deleteLine(3);
    expect(overlay.patchOf(3)).toBeUndefined();
    expect(overlay.isDeleted(3)).toBe(true);
    overlay.setLine(3, "back");
    expect(overlay.isDeleted(3)).toBe(false);
  });

  it("inserts at an offset and removes inserted lines", () => {
    const overlay = new EditOverlay();
    overlay.insertAt(5, 0, ["a", "d"]);
    overlay.insertAt(5, 1, ["b", "c"]);
    expect(overlay.insertedBefore(5)).toEqual(["a", "b", "c", "d"]);
    expect(overlay.setInserted(5, 3, "D")).toBe(true);
    expect(overlay.setInserted(5, 9, "?")).toBe(false);
    expect(overlay.setInserted(6, 0, "?")).toBe(false);
    overlay.removeInserted(5, [0, 2, 7]);
    expect(overlay.insertedBefore(5)).toEqual(["b", "D"]);
    overlay.removeInserted(5, [0, 1]);
    expect(overlay.insertedBefore(5)).toBeUndefined();
    overlay.removeInserted(9, [0]);
    expect(overlay.isDirty()).toBe(false);
  });

  it("lists insertions at or past a line, in order", () => {
    const overlay = new EditOverlay();
    overlay.insertAt(9, 0, ["nine"]);
    overlay.insertAt(4, 0, ["four"]);
    overlay.insertAt(1, 0, ["one"]);
    expect(overlay.insertionsFrom(4)).toEqual(["four", "nine"]);
  });

  it("knows where virtual and original numbering part ways", () => {
    const overlay = new EditOverlay();
    overlay.deleteLine(7);
    overlay.insertAt(3, 0, ["x"]);
    overlay.insertAt(7, 0, ["y"]);
    expect(overlay.interestingLines()).toEqual([3, 7]);
    overlay.deleteLine(1);
    expect(overlay.interestingLines()).toEqual([1, 3, 7]);
  });

  it("restores a snapshot without sharing arrays with it", () => {
    const overlay = new EditOverlay();
    overlay.setLine(0, "p");
    overlay.insertAt(2, 0, ["i"]);
    overlay.deleteLine(4);
    const snapshot = overlay.snapshot();
    overlay.reset();
    expect(overlay.isDirty()).toBe(false);
    overlay.restore(snapshot);
    overlay.setInserted(2, 0, "changed");
    expect(snapshot).toEqual({ patches: [[0, "p"]], insertions: [[2, ["i"]]], deletions: [4] });
    expect(overlay.applyToRange(0, ["a", "b", "c", "d", "e"])).toEqual(["p", "b", "changed", "c", "d"]);
  });
});

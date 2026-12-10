import { describe, expect, it } from "vitest";
import { EditOverlay } from "../EditOverlay";

function insert(overlay: EditOverlay, before: number, lines: string[]): void {
  overlay.insertions.set(before, lines);
  overlay.changed();
}

describe("EditOverlay", () => {
  it("starts clean, dirties on any edit, and tells when lines moved", () => {
    const overlay = new EditOverlay();
    expect(overlay.isDirty()).toBe(false);
    overlay.setLine(2, "two");
    expect(overlay.isDirty()).toBe(true);
    expect(overlay.hasStructure()).toBe(false);
    overlay.deletions.add(4);
    expect(overlay.hasStructure()).toBe(true);
  });

  it("brings back a deleted line it rewrites, and forgets a cleared patch", () => {
    const overlay = new EditOverlay();
    overlay.deletions.add(3);
    overlay.setLine(3, "back");
    expect(overlay.isDeleted(3)).toBe(false);
    expect(overlay.patchOf(3)).toBe("back");
    overlay.clearPatch(3);
    expect(overlay.patchOf(3)).toBeUndefined();
    expect(overlay.isDirty()).toBe(false);
  });

  it("reads and rewrites inserted lines, refusing those that do not exist", () => {
    const overlay = new EditOverlay();
    insert(overlay, 5, ["a", "b"]);
    expect(overlay.insertedLine(5, 1)).toBe("b");
    expect([overlay.insertedLine(5, 2), overlay.insertedLine(5, -1), overlay.insertedLine(6, 0)]).toEqual([undefined, undefined, undefined]);
    expect(overlay.setInsertedLine(5, 0, "A")).toBe(true);
    expect([overlay.setInsertedLine(5, 2, "?"), overlay.setInsertedLine(5, -1, "?"), overlay.setInsertedLine(6, 0, "?")]).toEqual([
      false,
      false,
      false,
    ]);
    expect(overlay.insertions.get(5)).toEqual(["A", "b"]);
  });

  it("sorts the insertion keys and counts virtual lines until told of a change", () => {
    const overlay = new EditOverlay();
    insert(overlay, 9, ["nine"]);
    insert(overlay, 1, ["one", "uno"]);
    overlay.deletions.addRange(3, 5);
    expect(overlay.insertionKeys()).toEqual([1, 9]);
    expect(overlay.virtualLineCount(10)).toBe(11);
    overlay.insertions.set(4, ["four"]);
    expect(overlay.insertionKeys()).toEqual([1, 9]);
    overlay.changed();
    expect(overlay.insertionKeys()).toEqual([1, 4, 9]);
    expect(overlay.virtualLineCount(10)).toBe(12);
  });

  it("restores a snapshot without sharing arrays with it", () => {
    const overlay = new EditOverlay();
    overlay.setLine(0, "p");
    insert(overlay, 2, ["i"]);
    overlay.deletions.add(4);
    const snapshot = overlay.snapshot();
    overlay.reset();
    expect(overlay.isDirty()).toBe(false);
    overlay.restore(snapshot);
    overlay.setInsertedLine(2, 0, "changed");
    expect(snapshot).toEqual({ patches: [[0, "p"]], insertions: [[2, ["i"]]], deletions: [[4, 5]] });
    expect(overlay.insertedLine(2, 0)).toBe("changed");
    expect(overlay.isDeleted(4)).toBe(true);
  });

  it("captures and puts back the edits of a range of keys only", () => {
    const overlay = new EditOverlay();
    overlay.setLine(1, "one");
    overlay.setLine(5, "five");
    insert(overlay, 6, ["six"]);
    overlay.deletions.addRange(7, 12);
    const before = overlay.captureDelta(5, 8);
    expect(before).toEqual({ lo: 5, hi: 8, patches: [[5, "five"]], insertions: [[6, ["six"]]], deletions: [[7, 9]] });
    overlay.reset();
    overlay.setLine(1, "ONE");
    overlay.setLine(6, "x");
    overlay.deletions.addRange(10, 11);
    overlay.restoreDelta(before);
    expect(overlay.snapshot()).toEqual({
      patches: [
        [1, "ONE"],
        [5, "five"],
      ],
      insertions: [[6, ["six"]]],
      deletions: [
        [7, 9],
        [10, 11],
      ],
    });
  });
});

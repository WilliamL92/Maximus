import { describe, expect, it } from "vitest";
import { EditOverlay } from "../../overlay/EditOverlay";
import { saveItems } from "../save-items";

function overlayWith(edits: { patches?: Array<[number, string]>; insertions?: Array<[number, string[]]>; deletions?: Array<[number, number]> }): EditOverlay {
  const overlay = new EditOverlay();
  for (const [line, content] of edits.patches ?? []) overlay.patches.set(line, content);
  for (const [line, lines] of edits.insertions ?? []) overlay.insertions.set(line, lines);
  for (const [start, end] of edits.deletions ?? []) overlay.deletions.addRange(start, end);
  overlay.changed();
  return overlay;
}

describe("saveItems", () => {
  it("lists the edits in file order, insertions first at one line", () => {
    const overlay = overlayWith({ patches: [[4, "four"]], insertions: [[4, ["new"]]], deletions: [[1, 3]] });
    expect(saveItems(overlay, 10)).toEqual([
      { kind: "delete", line: 1, end: 3 },
      { kind: "insert", line: 4, lines: ["new"] },
      { kind: "patch", line: 4, content: "four" },
    ]);
  });

  it("cuts a deleted range at the insertions inside it", () => {
    const overlay = overlayWith({ insertions: [[3, ["x"]], [5, ["y"]]], deletions: [[2, 8]] });
    expect(saveItems(overlay, 10).map((item) => [item.kind, item.line])).toEqual([
      ["delete", 2],
      ["insert", 3],
      ["delete", 3],
      ["insert", 5],
      ["delete", 5],
    ]);
    expect(saveItems(overlay, 10).filter((item) => item.kind === "delete")).toEqual([
      { kind: "delete", line: 2, end: 3 },
      { kind: "delete", line: 3, end: 5 },
      { kind: "delete", line: 5, end: 8 },
    ]);
  });

  it("lets a deletion win over a patch and drops what is out of the file", () => {
    const overlay = overlayWith({ patches: [[2, "gone"], [12, "past"], [-1, "before"]], deletions: [[2, 3], [11, 14]] });
    expect(saveItems(overlay, 10)).toEqual([{ kind: "delete", line: 2, end: 3 }]);
  });

  it("appends insertions keyed past the end, merged, and skips empty ones", () => {
    const overlay = overlayWith({ insertions: [[10, ["a"]], [15, ["b"]], [3, []]] });
    expect(saveItems(overlay, 10)).toEqual([{ kind: "insert", line: 10, lines: ["a", "b"] }]);
  });
});

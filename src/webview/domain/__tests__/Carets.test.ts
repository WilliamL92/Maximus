import { describe, expect, it } from "vitest";
import { Caret } from "../Caret";
import { Carets } from "../Carets";

function caretAt(line: number, col: number, anchor?: [number, number]): Caret {
  const caret = new Caret();
  caret.head = { line, col };
  caret.anchor = anchor ? { line: anchor[0], col: anchor[1] } : null;
  return caret;
}

function spans(carets: Carets) {
  return carets.all().map((caret) => [caret.anchor, caret.head]);
}

describe("Carets", () => {
  it("adds selections after the primary caret, the last one added last", () => {
    const carets = new Carets(caretAt(0, 3, [0, 0]));
    expect([carets.multiple, carets.last()]).toEqual([false, carets.primary]);
    carets.add({ fromLine: 4, fromCol: 1, toLine: 4, toCol: 4 });
    carets.add({ fromLine: 2, fromCol: 0, toLine: 2, toCol: 3 });
    expect(carets.multiple).toBe(true);
    expect(carets.last().range()).toEqual({ fromLine: 2, fromCol: 0, toLine: 2, toCol: 3 });
    expect(carets.last().head).toEqual({ line: 2, col: 3 });
    expect([...carets.lines()]).toEqual([0, 4, 2]);
  });

  it("collapses to the primary caret, and says whether there was more", () => {
    const carets = new Carets(caretAt(0, 1));
    carets.wordSearch = true;
    expect(carets.collapse()).toBe(false);
    expect(carets.wordSearch).toBe(false);
    carets.add({ fromLine: 1, fromCol: 0, toLine: 1, toCol: 1 });
    expect(carets.collapse()).toBe(true);
    expect(carets.all()).toEqual([carets.primary]);
  });

  it("drops the carets past the end of a shorter file", () => {
    const carets = new Carets(caretAt(0, 0));
    carets.add({ fromLine: 2, fromCol: 0, toLine: 2, toCol: 1 });
    carets.add({ fromLine: 5, fromCol: 0, toLine: 5, toCol: 1 });
    carets.add({ fromLine: 3, fromCol: 0, toLine: 6, toCol: 1 });
    carets.keepWithin(5);
    expect(carets.others.map((caret) => caret.head?.line)).toEqual([2]);
  });

  it("merges carets that met, the selection keeping its direction", () => {
    const carets = new Carets(caretAt(0, 2));
    carets.others.push(caretAt(0, 2), caretAt(1, 1, [1, 5]), caretAt(1, 4, [1, 7]), caretAt(2, 0));
    carets.merge();
    expect(spans(carets)).toEqual([
      [null, { line: 0, col: 2 }],
      [
        { line: 1, col: 7 },
        { line: 1, col: 1 },
      ],
      [null, { line: 2, col: 0 }],
    ]);
  });

  it("merges a caret at the edge of a selection, not two selections that touch", () => {
    const carets = new Carets(caretAt(0, 3, [0, 0]));
    carets.others.push(caretAt(0, 6, [0, 3]), caretAt(0, 6));
    carets.merge();
    expect(spans(carets)).toEqual([
      [
        { line: 0, col: 0 },
        { line: 0, col: 3 },
      ],
      [
        { line: 0, col: 3 },
        { line: 0, col: 6 },
      ],
    ]);
  });

  it("leaves the carets alone while the primary one is not placed", () => {
    const carets = new Carets(new Caret());
    carets.others.push(caretAt(0, 1), caretAt(0, 1));
    carets.merge();
    expect(carets.others).toHaveLength(2);
    expect([...carets.lines()]).toEqual([0]);
  });
});

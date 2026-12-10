import { describe, expect, it } from "vitest";
import { KeyPress } from "../NavigationKeys";
import { Harness, readyHarness } from "./editor-harness";

function press(h: Harness, key: string, mods: Partial<KeyPress> = {}): boolean {
  return h.editor.keyboard.onKeyDown({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods }, false);
}

const heads = (h: Harness) => h.state.carets.all().map((caret) => caret.head);
const at = (line: number, col: number) => ({ line, col });
const caretAt = (line: number, col: number) => ({ fromLine: line, fromCol: col, toLine: line, toCol: col });

/** "foo" selected three times by Ctrl+D. */
function threeFoos(): Harness {
  const h = readyHarness(3, ["foo x foo", "foo", "end"]);
  h.editor.caret.place({ line: 0, col: 0 }, false);
  for (let i = 0; i < 3; i++) press(h, "d", { ctrlKey: true });
  h.host.clear();
  return h;
}

describe("typing with several carets", () => {
  it("types at every caret, the lines sent from the bottom up", () => {
    const h = threeFoos();
    expect(press(h, "b")).toBe(true);
    expect([0, 1].map((line) => h.state.lines.get(line))).toEqual(["b x b", "b"]);
    expect(h.host.posted).toEqual([
      { type: "edit", line: 1, content: "b", prev: "foo", rev: 0 },
      { type: "edit", line: 0, content: "foo x b", prev: "foo x foo", rev: 0 },
      { type: "edit", line: 0, content: "b x b", prev: "foo x b", rev: 0 },
    ]);
    expect(heads(h)).toEqual([at(0, 1), at(0, 5), at(1, 1)]);
    expect(h.state.carets.wordSearch).toBe(false);
    press(h, "Backspace");
    expect([0, 1].map((line) => h.state.lines.get(line))).toEqual([" x ", ""]);
    expect(heads(h)).toEqual([at(0, 0), at(0, 3), at(1, 0)]);
  });

  it("splits the line at every caret, showing it before the host answers", () => {
    const h = readyHarness(2, ["ab", "ab"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.carets.add(caretAt(1, 1));
    h.host.clear();
    expect(press(h, "Enter")).toBe(true);
    expect(h.host.ofType("editRange").map(({ fromLine, replacement, expectFrom }) => [fromLine, replacement, expectFrom])).toEqual([
      [1, "\n", "ab"],
      [0, "\n", "ab"],
    ]);
    expect([0, 1, 2, 3].map((line) => h.state.lines.get(line))).toEqual(["a", "b", "a", "b"]);
    expect([h.state.lines.totalLines, h.viewport.spacer]).toEqual([4, 4 * 18]);
    expect(heads(h)).toEqual([at(1, 0), at(3, 0)]);
  });

  it("makes one caret of carets an edit brings together", () => {
    const h = readyHarness(1, ["abc"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.carets.add(caretAt(0, 2));
    press(h, "Backspace");
    expect(h.state.lines.get(0)).toBe("c");
    expect(h.state.carets.multiple).toBe(false);
  });

  it("drops the key until every caret's line is loaded", () => {
    const h = readyHarness(100, ["ab"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.carets.add(caretAt(60, 0));
    h.host.clear();
    expect(press(h, "x")).toBe(false);
    expect(h.host.ofType("requestLines").map(({ start, end }) => [start, end])).toEqual([[60, 61]]);
    expect(h.host.ofType("edit")).toEqual([]);
  });
});

describe("moving several carets", () => {
  it("moves every caret, and makes one of those that meet", () => {
    const h = readyHarness(3, ["abc", "abc", "abc"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.carets.add(caretAt(1, 1));
    h.state.carets.add(caretAt(2, 2));
    press(h, "ArrowLeft");
    expect(heads(h)).toEqual([at(0, 0), at(1, 0), at(2, 1)]);
    press(h, "End", { shiftKey: true });
    expect(h.state.carets.all().map((caret) => caret.range())).toEqual([
      { fromLine: 0, fromCol: 0, toLine: 0, toCol: 3 },
      { fromLine: 1, fromCol: 0, toLine: 1, toCol: 3 },
      { fromLine: 2, fromCol: 1, toLine: 2, toCol: 3 },
    ]);
    press(h, "Home");
    press(h, "ArrowUp");
    expect(heads(h)).toEqual([at(0, 0), at(1, 0)]);
  });

  it("leaves one caret after a click, a jump to an end, Select All or a double click", () => {
    const h = readyHarness(3, ["abc", "abc", "abc"]);
    const twoCarets = (): void => {
      h.editor.caret.place({ line: 0, col: 1 }, false);
      h.state.carets.add(caretAt(1, 1));
    };
    twoCarets();
    h.editor.caret.place({ line: 2, col: 0 }, false);
    expect(heads(h)).toEqual([at(2, 0)]);
    twoCarets();
    press(h, "End", { ctrlKey: true });
    expect(heads(h)).toEqual([at(2, 3)]);
    twoCarets();
    press(h, "a", { ctrlKey: true });
    expect(h.state.carets.multiple).toBe(false);
    twoCarets();
    h.editor.caret.selectWord({ line: 1, col: 1 });
    expect(h.state.carets.all().map((caret) => caret.range())).toEqual([{ fromLine: 1, fromCol: 0, toLine: 1, toCol: 3 }]);
  });

  it("drops the added carets when the host reloads the view", () => {
    const h = readyHarness(3, ["abc", "abc", "abc"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.carets.add(caretAt(2, 1));
    h.editor.receive({ type: "invalidate", line: 1, rev: 1, seen: 0 });
    expect(h.state.carets.multiple).toBe(false);
  });
});

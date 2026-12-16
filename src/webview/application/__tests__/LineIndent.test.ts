import { describe, expect, it } from "vitest";
import { cutMark } from "../../../protocol/clipboard";
import { webviewText } from "../../../protocol/webview-text";
import { Harness, readyHarness } from "./editor-harness";

function press(h: Harness, shiftKey: boolean): boolean {
  return h.editor.keyboard.onKeyDown({ key: "Tab", ctrlKey: false, metaKey: false, shiftKey, altKey: false }, false);
}

function select(h: Harness, from: [number, number], to: [number, number]): void {
  h.editor.caret.place({ line: from[0], col: from[1] }, false);
  h.editor.caret.place({ line: to[0], col: to[1] }, true);
}

describe("LineIndent", () => {
  it("takes a tab or the spaces back to a tab stop off the caret's line with Shift+Tab", () => {
    const h = readyHarness(4, ["\tabc", "      x", "z"]);
    h.editor.caret.place({ line: 0, col: 2 }, false);
    expect(press(h, true)).toBe(true);
    h.editor.caret.place({ line: 1, col: 7 }, false);
    press(h, true);
    expect(h.host.posted).toEqual([
      { type: "edit", line: 0, content: "abc", prev: "\tabc", rev: 0 },
      { type: "edit", line: 1, content: "    x", prev: "      x", rev: 0 },
    ]);
    expect(h.state.caret.head).toEqual({ line: 1, col: 5 });
    h.host.clear();
    h.editor.caret.place({ line: 2, col: 1 }, false);
    expect([press(h, true), h.host.posted]).toEqual([true, []]);
  });

  it("moves the lines of a selection as one edit, Tab right and Shift+Tab back", () => {
    const h = readyHarness(4, ["ab", "", "cd", "ef"]);
    select(h, [0, 1], [2, 1]);
    press(h, false);
    expect(h.host.posted[0]).toMatchObject({ type: "editRange", fromLine: 0, fromCol: 0, toLine: 2, toCol: 2, replacement: "\tab\n\n\tcd", expectFrom: "ab", expectTo: "cd" });
    expect([0, 1, 2, 3].map((line) => h.state.lines.get(line))).toEqual(["\tab", "", "\tcd", "ef"]);
    expect([h.state.caret.anchor, h.state.caret.head]).toEqual([{ line: 0, col: 2 }, { line: 2, col: 2 }]);
    press(h, true);
    expect(h.host.posted[1]).toMatchObject({ type: "editRange", fromLine: 0, toLine: 2, replacement: "ab\n\ncd" });
    expect([h.state.caret.anchor, h.state.caret.head]).toEqual([{ line: 0, col: 1 }, { line: 2, col: 1 }]);
  });

  it("leaves out the line a selection reaches only at its start", () => {
    const h = readyHarness(3, ["a", "b", "c"]);
    select(h, [0, 0], [2, 0]);
    press(h, false);
    expect(h.host.posted[0]).toMatchObject({ type: "editRange", fromLine: 0, toLine: 1, replacement: "\ta\n\tb" });
    expect([h.state.caret.anchor, h.state.caret.head]).toEqual([{ line: 0, col: 0 }, { line: 2, col: 0 }]);
  });

  it("moves the line of every caret, and never a line cut for its length", () => {
    const h = readyHarness(4, ["\ta", "b", "\tc", `\td${cutMark(webviewText.lineTruncated)}`]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.carets.add({ fromLine: 2, fromCol: 2, toLine: 3, toCol: 1 });
    press(h, true);
    expect(h.host.posted).toEqual([
      { type: "edit", line: 2, content: "c", prev: "\tc", rev: 0 },
      { type: "edit", line: 0, content: "a", prev: "\ta", rev: 0 },
    ]);
    expect(h.state.carets.others[0].anchor).toEqual({ line: 2, col: 1 });
  });

  it("loads the lines a selection lacks first, and leaves a too large one alone", () => {
    const h = readyHarness(3000, ["\ta"]);
    select(h, [0, 0], [800, 1]);
    expect(press(h, true)).toBe(true);
    // The lines of the view are on their way already.
    expect(h.host.posted).toEqual([expect.objectContaining({ type: "requestLines", end: 801 })]);
    h.host.clear();
    select(h, [0, 0], [2500, 1]);
    press(h, true);
    expect(h.host.posted).toEqual([]);
  });
});

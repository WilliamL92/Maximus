import { describe, expect, it } from "vitest";
import { editorHarness, numberedLines, readyHarness } from "./editor-harness";

describe("CaretController", () => {
  it("places the caret and extends a selection without scrolling", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.caret.place({ line: 3, col: 99 }, false);
    expect(h.state.caret.head).toEqual({ line: 3, col: 6 });
    h.editor.caret.place({ line: 5, col: 2 }, true);
    expect(h.state.caret.range()).toEqual({ fromLine: 3, fromCol: 6, toLine: 5, toCol: 2 });
    expect(h.viewport.top).toBe(0);
  });

  it("does nothing in an empty file", () => {
    const h = editorHarness();
    h.editor.caret.place({ line: 0, col: 0 }, false);
    expect(h.state.caret.head).toBeNull();
  });

  it("scrolls a caret moved below the view back into it", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.caret.moveLines(15, false);
    expect(h.state.caret.head).toEqual({ line: 15, col: 0 });
    expect(h.viewport.top).toBe(6 * 18);
    expect(h.state.anchors.programmaticScroll).toBe(true);
    h.scheduler.advance(0);
    expect(h.state.anchors.programmaticScroll).toBe(false);
  });

  it("leaves the view still while the caret moves among the lines shown at the top of the file", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.caret.place({ line: 2, col: 0 }, false);
    h.editor.caret.moveLines(-1, false);
    expect(h.viewport.top).toBe(0);
    h.editor.caret.moveLines(8, false);
    expect(h.viewport.top).toBe(0);
    h.editor.caret.moveLines(1, false);
    expect(h.state.caret.head).toEqual({ line: 10, col: 0 });
    expect(h.viewport.top).toBe(18);
  });

  it("keeps the column aimed for across short lines", () => {
    const h = readyHarness(100, ["long line", "ab", "another one"]);
    h.editor.caret.place({ line: 0, col: 7 }, false);
    h.editor.caret.moveLines(1, false);
    expect(h.state.caret.head).toEqual({ line: 1, col: 2 });
    h.editor.caret.moveLines(1, true);
    expect(h.state.caret.head).toEqual({ line: 2, col: 7 });
    expect(h.state.caret.anchor).toEqual({ line: 1, col: 2 });
  });

  it("moves by characters across line ends", () => {
    const h = readyHarness(100, ["ab", "cd"]);
    h.editor.caret.place({ line: 0, col: 2 }, false);
    h.editor.caret.moveChars(1, false);
    expect(h.state.caret.head).toEqual({ line: 1, col: 0 });
    h.editor.caret.moveChars(-1, false);
    expect(h.state.caret.head).toEqual({ line: 0, col: 2 });
  });

  it("goes to the ends of the line and of the file", () => {
    const h = readyHarness(100, ["abc", "defgh"]);
    h.editor.caret.place({ line: 1, col: 2 }, false);
    h.editor.caret.end(false, false);
    expect(h.state.caret.head).toEqual({ line: 1, col: 5 });
    h.editor.caret.home(false, true);
    expect(h.state.caret.head).toEqual({ line: 1, col: 0 });
    h.editor.caret.end(true, false);
    expect(h.state.caret.head).toEqual({ line: 99, col: 1e9 });
    h.editor.caret.home(true, false);
    expect(h.state.caret.head).toEqual({ line: 0, col: 0 });
  });

  it("selects the whole file once it is indexed", () => {
    const h = editorHarness();
    expect(h.editor.caret.selectAll()).toBe(false);
    const ready = readyHarness(3, ["a", "b", "last"]);
    expect(ready.editor.caret.selectAll()).toBe(true);
    expect(ready.state.caret.range()).toEqual({ fromLine: 0, fromCol: 0, toLine: 2, toCol: 4 });
    expect(ready.viewport.selectionsCleared).toBe(1);
  });

  it("selects the caret's line and its line break, one line more at each press, up to the file's end", () => {
    expect(editorHarness().editor.caret.selectLines()).toBe(false);
    const h = readyHarness(3, ["a", "bc", "last"]);
    h.editor.caret.place({ line: 1, col: 1 }, false);
    expect(h.editor.caret.selectLines()).toBe(true);
    expect(h.state.caret.range()).toEqual({ fromLine: 1, fromCol: 0, toLine: 2, toCol: 0 });
    h.editor.caret.selectLines();
    expect(h.state.caret.range()).toEqual({ fromLine: 1, fromCol: 0, toLine: 2, toCol: 4 });
    h.editor.caret.selectLines();
    expect(h.state.caret.range()).toEqual({ fromLine: 1, fromCol: 0, toLine: 2, toCol: 4 });
  });

  it("selects the lines of every caret: selections that touch stay apart, those that overlap merge", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.caret.place({ line: 2, col: 3 }, false);
    h.state.carets.add({ fromLine: 3, fromCol: 1, toLine: 3, toCol: 1 });
    h.editor.caret.selectLines();
    expect(h.state.carets.all().map((caret) => caret.range())).toEqual([
      { fromLine: 2, fromCol: 0, toLine: 3, toCol: 0 },
      { fromLine: 3, fromCol: 0, toLine: 4, toCol: 0 },
    ]);
    h.editor.caret.selectLines();
    expect(h.state.carets.all().map((caret) => caret.range())).toEqual([{ fromLine: 2, fromCol: 0, toLine: 5, toCol: 0 }]);
  });

  it("brings the line after the selection into view, as a key does, freeing a line an arrow pinned", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.caret.place({ line: 9, col: 2 }, false);
    h.state.anchors.topAnchorLine = 0;
    h.editor.caret.selectLines();
    expect(h.state.caret.head).toEqual({ line: 10, col: 0 });
    expect(h.viewport.top).toBe(18);
    expect(h.state.anchors.topAnchorLine).toBe(-1);
  });

  it("selects the word under a position", () => {
    const h = readyHarness(100, ["foo bar_2 + baz"]);
    expect(h.editor.caret.selectWord({ line: 0, col: 6 })).toBe(true);
    expect(h.state.caret.range()).toEqual({ fromLine: 0, fromCol: 4, toLine: 0, toCol: 9 });
    expect(h.editor.caret.selectWord({ line: 0, col: 10 })).toBe(false);
    expect(h.editor.caret.selectWord({ line: 50, col: 0 })).toBe(false);
  });
});

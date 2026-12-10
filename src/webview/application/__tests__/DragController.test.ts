import { describe, expect, it } from "vitest";
import { numberedLines, readyHarness } from "./editor-harness";

describe("DragController", () => {
  it("accepts the primary button alone, outside a Replace All", () => {
    const { editor, state } = readyHarness(100);
    expect(editor.drag.accepts(0, 1, "mouse")).toBe(true);
    expect(editor.drag.accepts(0, 0, "pen")).toBe(true);
    expect(editor.drag.accepts(0, 3, "mouse")).toBe(false);
    expect(editor.drag.accepts(2, 2, "mouse")).toBe(false);
    state.replaceLocked = true;
    expect(editor.drag.accepts(0, 1, "mouse")).toBe(false);
  });

  it("selects from the press to the pointer", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.drag.press({ line: 2, col: 1 }, false, 7);
    expect(h.editor.drag.follows(7)).toBe(true);
    expect(h.editor.drag.follows(8)).toBe(false);
    h.editor.drag.hover({ line: 4, col: 3 });
    h.editor.drag.hover(null);
    expect(h.state.caret.range()).toEqual({ fromLine: 2, fromCol: 1, toLine: 4, toCol: 3 });
    expect(h.editor.drag.release(8)).toBe(false);
    expect(h.editor.drag.release(7)).toBe(true);
    expect(h.editor.drag.follows(7)).toBe(false);
    expect(h.editor.drag.release(null)).toBe(false);
  });

  it("extends the selection on a shift press without starting a drag", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.drag.press({ line: 3, col: 2 }, true, 1);
    expect(h.state.caret.range()).toEqual({ fromLine: 0, fromCol: 0, toLine: 3, toCol: 2 });
    expect(h.editor.drag.follows(1)).toBe(false);
  });

  it("scrolls a line every 50 ms past an edge, the selection following", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.editor.drag.press({ line: 5, col: 2 }, false, 1);
    h.editor.drag.autoScroll(1);
    h.editor.drag.autoScroll(1);
    h.scheduler.advance(100);
    expect(h.viewport.top).toBe(36);
    expect(h.state.caret.head).toEqual({ line: 7, col: 2 });
    expect(h.state.caret.anchor).toEqual({ line: 5, col: 2 });
    h.editor.drag.autoScroll(-1);
    h.scheduler.advance(50);
    expect(h.viewport.top).toBe(18);
    h.editor.drag.hover({ line: 3, col: 0 });
    h.scheduler.advance(200);
    expect(h.viewport.top).toBe(18);
    h.editor.drag.autoScroll(1);
    h.editor.drag.release(null);
    expect(h.scheduler.pendingTimers).toBe(0);
  });

  it("stops scrolling once no drag runs", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.editor.drag.autoScroll(1);
    h.scheduler.advance(50);
    expect(h.viewport.top).toBe(0);
    expect(h.scheduler.pendingTimers).toBe(0);
  });

  it("selects a word on a double-click, not during a Replace All", () => {
    const h = readyHarness(100, ["alpha beta"]);
    expect(h.editor.drag.selectWord(null)).toBe(false);
    expect(h.editor.drag.selectWord({ line: 0, col: 7 })).toBe(true);
    expect(h.state.caret.range()).toEqual({ fromLine: 0, fromCol: 6, toLine: 0, toCol: 10 });
    h.state.replaceLocked = true;
    expect(h.editor.drag.selectWord({ line: 0, col: 1 })).toBe(false);
  });

  it("ends the drag the second press of a double-click began: moving on keeps the word", () => {
    const h = readyHarness(100, ["alpha beta"]);
    h.editor.drag.press({ line: 0, col: 7 }, false, 1);
    expect(h.editor.drag.selectWord({ line: 0, col: 7 })).toBe(true);
    expect(h.editor.drag.follows(1)).toBe(false);
    expect(h.state.caret.range()).toEqual({ fromLine: 0, fromCol: 6, toLine: 0, toCol: 10 });
  });
});

import { describe, expect, it } from "vitest";
import { answerLines, numberedLines, readyHarness } from "./editor-harness";

describe("ScrollController", () => {
  it("draws the rows under a scroll and drops the anchor", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.state.anchors.anchorLine = 500;
    h.viewport.top = 360;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.anchorLine).toBe(-1);
    expect(h.lines.lastDraw).toEqual([18, 32]);
    expect(h.lines.offset).toBe(18 * 18);
  });

  it("steps one line for a small scroll no wheel or key caused", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.viewport.top = 40;
    h.editor.scroll.onScroll();
    // The step starts from the line at the top of the view, not from the
    // buffer rows drawn above it, which the start of the file cuts short.
    expect(h.state.anchors.topAnchorLine).toBe(1);
    expect(h.viewport.top).toBe(18);
    expect(h.lines.lastDraw).toEqual([0, 13]);
    h.viewport.top = 70;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(1);
    h.scheduler.advance(100);
    h.viewport.top = 30;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(0);
  });

  it("scrolls freely after a wheel or a key", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.state.anchors.topAnchorLine = 7;
    h.editor.scroll.onWheel();
    expect(h.state.anchors.topAnchorLine).toBe(-1);
    h.viewport.top = 40;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(-1);
    h.scheduler.advance(100);
    h.editor.scroll.noteKeyScroll();
    h.viewport.top = 20;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(-1);
    expect(h.lines.lastDraw).toEqual([0, 13]);
  });

  it("follows a dragged thumb after an arrow step", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.viewport.top = 40;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(1);
    h.scheduler.advance(100);
    h.viewport.top = 9000;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(-1);
    expect(h.lines.lastDraw).toEqual([498, 512]);
  });

  it("shows the last and the first line when a small scroll ends at the bottom or the top", () => {
    const h = readyHarness(100_000_000);
    const bottom = h.viewport.spacer - h.viewport.height;
    h.viewport.top = bottom - 30;
    h.editor.scroll.onScroll();
    h.scheduler.advance(100);
    h.viewport.top = bottom;
    h.editor.scroll.onScroll();
    expect(h.viewport.top).toBe(bottom);
    expect(h.lines.lastDraw).toEqual([99_999_988, 100_000_000]);
    h.scheduler.advance(100);
    h.viewport.top = 30;
    h.editor.scroll.onScroll();
    h.scheduler.advance(100);
    h.viewport.top = 0;
    h.editor.scroll.onScroll();
    expect(h.state.anchors.topAnchorLine).toBe(-1);
    expect(h.lines.lastDraw).toEqual([0, 12]);
  });

  it("keeps the anchors through a scroll it caused", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.editor.scroll.jumpToLine(500);
    expect(h.state.anchors.anchorLine).toBe(500);
    expect(h.viewport.top).toBe(500 * 18 - 90);
    expect(h.lines.lastDraw).toEqual([493, 507]);
    h.editor.scroll.onScroll();
    expect(h.state.anchors.anchorLine).toBe(500);
    h.scheduler.advance(0);
    expect(h.state.anchors.programmaticScroll).toBe(false);
  });

  it("resizes the spacer with the window", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.viewport.spacer = 0;
    h.viewport.height = 360;
    h.editor.scroll.onResize();
    expect(h.viewport.spacer).toBe(18_000);
    expect(h.lines.lastDraw).toEqual([0, 22]);
  });
});

describe("Renderer", () => {
  it("renders once per frame however many updates come", () => {
    const h = readyHarness(100, numberedLines(12));
    const draws = h.lines.draws.length;
    h.editor.caret.place({ line: 1, col: 0 }, false);
    h.editor.caret.place({ line: 2, col: 0 }, false);
    expect(h.scheduler.pendingFrames).toBe(1);
    h.scheduler.flushFrames();
    expect(h.lines.draws).toHaveLength(draws + 1);
    expect(h.lines.carets).toBeGreaterThan(0);
  });

  it("cuts the rows at the end of the scroll range", () => {
    const h = readyHarness(100_000_000);
    expect(h.lines.rangeEnd).toBe(30_000_000);
    expect(h.viewport.spacer).toBe(30_000_000);
  });

  it("drops the lines far from the view, the caret's kept", () => {
    const h = readyHarness(10_000);
    h.viewport.top = 1500 * 18;
    h.editor.scroll.onScroll();
    answerLines(h, numberedLines(3000));
    h.scheduler.flushFrames();
    expect(h.state.lines.get(0)).toBe("line 0");
    expect(h.state.lines.get(1)).toBeUndefined();
    expect(h.state.lines.get(498)).toBe("line 498");
    expect(h.state.lines.get(2512)).toBe("line 2512");
    expect(h.state.lines.get(2513)).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { editorHarness, numberedLines, readyHarness } from "./editor-harness";

const query = { query: "alpha", isRegex: true, caseSensitive: false, wholeWord: true };

describe("SearchController", () => {
  it("opens the bar, with the replace row on demand", () => {
    const h = readyHarness(10);
    h.editor.search.open(false);
    expect([h.editor.search.isOpen(), h.search.withReplace]).toEqual([true, false]);
    h.editor.search.open(true);
    expect(h.search.withReplace).toBe(true);
  });

  it("closes the bar, forgets the search and tells the host", () => {
    const h = readyHarness(10, numberedLines(10));
    h.search.input = query;
    h.editor.search.run();
    h.search.progress = { percent: 5, label: "x" };
    h.editor.search.close();
    expect(h.search.opened).toBe(false);
    expect([h.search.count, h.search.progress]).toEqual(["", null]);
    expect(h.state.search.active).toBe(false);
    expect(h.host.posted[h.host.posted.length - 1]).toEqual({ type: "cancelSearch" });
    expect(h.viewport.focused).toBe(1);
  });

  it("searches once typing pauses for 250 ms", () => {
    const h = readyHarness(10);
    h.search.input = query;
    h.editor.search.onQueryTyped();
    h.scheduler.advance(200);
    h.editor.search.onQueryTyped();
    h.scheduler.advance(249);
    expect(h.host.ofType("search")).toEqual([]);
    h.scheduler.advance(1);
    expect(h.host.ofType("search")).toEqual([{ type: "search", requestId: 2, ...query }]);
    expect(h.search.count).toBe("…");
    expect(h.search.progress).toEqual({ percent: 0, label: formatText(webviewText.searchingPercent, "0.0") });
    expect(h.state.search.active).toBe(true);
  });

  it("clears the count for an empty query", () => {
    const h = readyHarness(10);
    h.search.count = "3 found";
    h.state.search.pending = true;
    h.editor.search.run();
    expect([h.search.count, h.state.search.pending]).toEqual(["", false]);
    expect(h.host.posted).toEqual([]);
  });

  it("waits for the index before searching", () => {
    const h = editorHarness();
    h.search.input = query;
    h.editor.search.run();
    expect(h.state.search.pending).toBe(true);
    expect(h.search.count).toBe(webviewText.waitingForIndexing);
  });

  it("steps through the hits on Enter, once there are some", () => {
    const h = readyHarness(10);
    h.search.input = query;
    h.editor.search.submit(false);
    expect(h.host.ofType("search")).toHaveLength(1);
    h.editor.search.navigate("next");
    expect(h.host.ofType("queryHitNav")).toEqual([]);
    h.state.search.totalHits = 4;
    h.state.search.current = { line: 1, column: 0, length: 5, index: 2 };
    h.editor.search.submit(true);
    h.editor.search.submit(false);
    expect(h.host.ofType("queryHitNav")).toEqual([
      { type: "queryHitNav", requestId: 3, direction: "prev", currentIndex: 2 },
      { type: "queryHitNav", requestId: 4, direction: "next", currentIndex: 2 },
    ]);
  });

  it("asks for the hits around the view, 60 ms after the last scroll", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.state.search.totalHits = 9;
    h.viewport.top = 18 * 300;
    h.editor.scroll.onScroll();
    h.scheduler.advance(30);
    h.viewport.top = 18 * 400;
    h.editor.scroll.onScroll();
    h.scheduler.advance(59);
    expect(h.host.ofType("queryHitsRange")).toEqual([]);
    h.scheduler.advance(1);
    expect(h.host.ofType("queryHitsRange")).toEqual([
      { type: "queryHitsRange", requestId: h.state.search.rangeId, lineFrom: 298, lineTo: 512 },
    ]);
    h.state.search.hits.fill(298, 512, []);
    h.editor.scroll.onScroll();
    h.scheduler.advance(60);
    expect(h.host.ofType("queryHitsRange")).toHaveLength(1);
  });
});

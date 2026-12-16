import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { Harness, numberedLines, readyHarness } from "./editor-harness";

function searching(): Harness {
  const h = readyHarness(1000, numberedLines(12));
  h.search.input = { query: "line", isRegex: false, caseSensitive: false, wholeWord: false };
  h.editor.search.run();
  h.host.clear();
  return h;
}

describe("SearchResults", () => {
  it("counts the hits as they come, for the search awaited only", () => {
    const h = searching();
    const requestId = h.state.search.searchId;
    h.editor.receive({ type: "searchCount", requestId, count: 12345 });
    expect(h.search.count).toBe(formatText(webviewText.foundSoFar, (12345).toLocaleString()));
    h.editor.receive({ type: "searchCount", requestId: requestId - 1, count: 1 });
    h.editor.receive({ type: "searchProgress", requestId: requestId - 1, bytesRead: 1, totalBytes: 2 });
    expect(h.search.count).toBe(formatText(webviewText.foundSoFar, (12345).toLocaleString()));
    h.editor.receive({ type: "searchProgress", requestId, bytesRead: 1, totalBytes: 8 });
    expect(h.search.progress).toEqual({ percent: 12.5, label: formatText(webviewText.searchingPercent, "12.5") });
    h.editor.receive({ type: "searchProgress", requestId, bytesRead: 1, totalBytes: 0 });
    expect(h.search.progress?.percent).toBe(0);
  });

  it("reports no results", () => {
    const h = searching();
    h.editor.receive({ type: "searchDone", requestId: h.state.search.searchId - 1, totalHits: 3 });
    expect(h.state.search.active).toBe(true);
    h.editor.receive({ type: "searchDone", requestId: h.state.search.searchId, totalHits: 0 });
    expect(h.search.count).toBe(webviewText.noResults);
    expect([h.state.search.active, h.search.progress]).toEqual([false, null]);
    expect(h.host.posted).toEqual([]);
  });

  it("goes to the first hit when the search ends", () => {
    const h = searching();
    h.state.search.hits.fill(0, 100, []);
    h.editor.receive({ type: "searchDone", requestId: h.state.search.searchId, totalHits: 3 });
    expect(h.search.count).toBe(formatText(webviewText.found, "3"));
    expect(h.host.posted).toEqual([
      { type: "queryHitNav", requestId: h.state.search.navId, direction: "first", currentIndex: -1 },
      { type: "queryHitsRange", requestId: h.state.search.rangeId, lineFrom: 0, lineTo: 112 },
    ]);
    expect(h.scheduler.pendingFrames).toBe(1);
  });

  it("draws the hits of the range awaited", () => {
    const h = searching();
    const hits = [{ line: 3, column: 1, length: 2, index: 0 }];
    h.editor.receive({ type: "hitsRange", requestId: h.state.search.rangeId + 1, lineFrom: 0, lineTo: 9, hits });
    expect(h.state.search.hits.on(3)).toBeUndefined();
    h.editor.receive({ type: "hitsRange", requestId: h.state.search.rangeId, lineFrom: 0, lineTo: 9, hits });
    expect(h.state.search.hits.on(3)).toEqual([{ column: 1, length: 2, index: 0 }]);
    expect(h.scheduler.pendingFrames).toBe(1);
  });

  it("centers the current hit and shows its rank", () => {
    const h = searching();
    h.editor.receive({ type: "searchDone", requestId: h.state.search.searchId, totalHits: 5000 });
    const hit = { line: 700, column: 2, length: 4, index: 1499 };
    h.editor.receive({ type: "hitNav", requestId: h.state.search.navId - 1, hit, total: 5000 });
    expect(h.state.search.current).toBeNull();
    h.editor.receive({ type: "hitNav", requestId: h.state.search.navId, hit, total: 5000 });
    expect(h.state.search.current).toEqual(hit);
    expect(h.search.count).toBe(formatText(webviewText.hitPosition, (1500).toLocaleString(), (5000).toLocaleString()));
    expect(h.state.anchors.anchorLine).toBe(700);
    expect(h.host.posted[h.host.posted.length - 1]).toMatchObject({ type: "queryHitsRange", lineFrom: 593, lineTo: 807 });
    h.editor.receive({ type: "hitNav", requestId: h.state.search.navId, hit: null, total: 5000 });
    expect([h.state.search.current, h.search.count]).toEqual([null, formatText(webviewText.found, (5000).toLocaleString())]);
    h.editor.receive({ type: "hitNav", requestId: h.state.search.navId, hit: null, total: 0 });
    expect([h.state.search.totalHits, h.search.count]).toEqual([0, webviewText.noResults]);
  });

  it("keeps the view where it is when the host counts again after the file changed", () => {
    const h = searching();
    const searchId = h.state.search.searchId;
    h.editor.receive({ type: "searchDone", requestId: searchId, totalHits: 5000 });
    const hit = { line: 700, column: 2, length: 4, index: 1499 };
    h.editor.receive({ type: "hitNav", requestId: h.state.search.navId, hit, total: 5000 });
    h.host.clear();
    h.editor.receive({ type: "searchDone", requestId: searchId, totalHits: 4000 });
    expect(h.state.search.current).toEqual(hit);
    expect(h.search.count).toBe(formatText(webviewText.hitPosition, (1500).toLocaleString(), (4000).toLocaleString()));
    expect(h.host.posted.map((message) => message.type)).toEqual(["queryHitsRange"]);
    h.editor.receive({ type: "searchDone", requestId: searchId, totalHits: 1000 });
    expect([h.state.search.current, h.search.count]).toEqual([null, formatText(webviewText.found, (1000).toLocaleString())]);
  });

  it("drops the answers still on their way once the search is closed", () => {
    const h = searching();
    const { searchId } = h.state.search;
    h.editor.search.close();
    h.host.clear();
    h.editor.receive({ type: "searchDone", requestId: searchId, totalHits: 3 });
    expect([h.host.posted, h.state.search.totalHits]).toEqual([[], 0]);
  });
});

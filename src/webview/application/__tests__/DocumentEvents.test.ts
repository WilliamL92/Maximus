import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { editorHarness, numberedLines, readyHarness } from "./editor-harness";

const ready = { type: "ready", totalLines: 100, totalBytes: 3 * 1024 * 1024, fileName: "f.txt", language: "plaintext", rev: 0, seen: 0 } as const;

describe("DocumentEvents", () => {
  it("shows the indexing progress", () => {
    const h = editorHarness();
    h.editor.receive({ type: "indexing", state: "start" });
    expect(h.progress.visible).toBe(true);
    expect(h.progress.shown).toEqual({ percent: 0, label: formatText(webviewText.indexingPercent, "0.0") });
    expect(h.status.status).toBe(webviewText.indexing);
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 1, totalBytes: 3, linesIndexed: 9 });
    expect(h.progress.shown?.label).toBe(formatText(webviewText.indexingPercent, "33.3"));
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 5, totalBytes: 0, linesIndexed: 0 });
    expect(h.progress.shown?.percent).toBe(0);
  });

  it("opens the file once it is indexed", () => {
    const h = editorHarness();
    h.editor.receive({ type: "indexing", state: "start" });
    h.editor.receive(ready);
    expect(h.status.status).toBe(formatText(webviewText.opened, "f.txt", "3.0"));
    expect(h.viewport.spacer).toBe(1800);
    expect(h.progress.shown).toEqual({ percent: 100, label: webviewText.done });
    expect(h.state.caret.head).toEqual({ line: 0, col: 0 });
    expect(h.lines.lastDraw).toEqual([0, 12]);
    expect(h.lines.gutterFor).toBe(100);
    expect(h.host.posted).toEqual([{ type: "requestLines", start: 0, end: 12, requestId: 1 }]);
    h.scheduler.advance(599);
    expect(h.progress.visible).toBe(true);
    h.scheduler.advance(1);
    expect(h.progress.visible).toBe(false);
  });

  it("places no caret in an empty file", () => {
    const h = editorHarness();
    h.editor.receive({ ...ready, totalLines: 0 });
    expect(h.state.caret.head).toBeNull();
    expect(h.lines.cleared).toBe(1);
  });

  it("runs the search and the replace asked for while indexing", () => {
    const h = editorHarness();
    h.search.input.query = "alpha";
    h.editor.search.run();
    h.editor.replace.run();
    expect(h.search.count).toBe(webviewText.waitingForIndexing);
    expect(h.replace.note).toBe(webviewText.waitingForIndexing);
    expect(h.host.posted).toEqual([]);
    h.editor.receive(ready);
    const query = { query: "alpha", isRegex: false, caseSensitive: false, wholeWord: false };
    expect(h.host.ofType("search")).toEqual([{ type: "search", requestId: 2, ...query }]);
    expect(h.host.ofType("confirmReplaceAll")).toEqual([{ type: "confirmReplaceAll", ...query, replacement: "omega" }]);
    expect([h.replace.busy, h.replace.note, h.replace.locked]).toEqual([true, webviewText.confirming, false]);
  });

  it("draws the lines its request asked for, and drops answers it did not ask for", () => {
    const h = readyHarness(100);
    const draws = h.lines.draws.length;
    h.editor.receive({ type: "lines", requestId: 99, start: 0, lines: ["stray"], totalLines: 100 });
    h.scheduler.flushFrames();
    expect([h.state.lines.get(0), h.lines.draws.length]).toEqual([undefined, draws]);
    // The request sent on ready.
    h.editor.receive({ type: "lines", requestId: 1, start: 0, lines: numberedLines(12), totalLines: 100 });
    h.scheduler.flushFrames();
    expect([h.state.lines.get(3), h.lines.draws.length]).toEqual(["line 3", draws + 1]);
  });

  it("drops an answer asked for before the lines were renumbered", () => {
    const h = readyHarness(100);
    h.editor.receive({ type: "editRangeApplied", undone: true, totalLines: 100, rev: 1, seen: 0 });
    h.editor.receive({ type: "lines", requestId: 1, start: 0, lines: numberedLines(12), totalLines: 100 });
    expect(h.state.lines.get(0)).toBeUndefined();
    expect(h.host.ofType("requestLines").map((request) => request.requestId)).toEqual([2]);
  });

  it("takes the line count an answer carries, and keeps a line edited since its request", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "saved", totalLines: 100, totalBytes: 1, rev: 0, seen: 0 });
    const refresh = h.host.ofType("requestLines")[0];
    h.editor.caret.place({ line: 3, col: 0 }, false);
    h.editor.keyboard.onKeyDown({ key: "X", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, false);
    h.state.caret.head = { line: 9, col: 0 };
    h.editor.receive({ type: "lines", requestId: refresh.requestId, start: 0, lines: numberedLines(5), totalLines: 5 });
    expect([h.state.lines.get(3), h.state.lines.get(4), h.state.lines.totalLines]).toEqual(["Xline 3", "line 4", 5]);
    expect(h.state.caret.head).toEqual({ line: 4, col: 0 });
  });

  it("asks again for a line changed in the host, or for all when edits crossed it", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "invalidate", line: 3, rev: 1, seen: 0 });
    h.scheduler.flushFrames();
    expect(h.host.posted).toEqual([{ type: "requestLines", start: 3, end: 4, requestId: 2 }]);
    expect(h.state.sync.rev).toBe(1);
    h.state.sync.editsSent = 1;
    h.editor.receive({ type: "invalidate", line: 5, rev: 2, seen: 0 });
    expect(h.state.lines.get(0)).toBeUndefined();
  });

  it("follows the host's line count after a range edit, and reloads after an undo", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "editRangeApplied", requestId: 9, undone: false, totalLines: 120, rev: 0, seen: 0 });
    expect(h.viewport.spacer).toBe(120 * 18);
    expect(h.host.posted).toEqual([]);
    h.state.search.hits.fill(0, 50, [{ line: 1, column: 0, length: 1, index: 0 }]);
    h.editor.receive({ type: "editRangeApplied", requestId: 9, undone: true, totalLines: 120, rev: 1, seen: 0 });
    expect(h.state.lines.get(0)).toBeUndefined();
    expect(h.state.search.hits.on(1)).toBeUndefined();
    expect(h.host.ofType("requestLines")).toEqual([{ type: "requestLines", start: 0, end: 12, requestId: 2 }]);
  });

  it("places the caret where the host says once it saw every edit", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "editRangeApplied", undone: false, resync: true, totalLines: 60, caretLine: 50, caretCol: 2, rev: 1, seen: 0 });
    expect(h.state.caret.head).toEqual({ line: 50, col: 2 });
    expect(h.viewport.top).toBeGreaterThan(0);
    h.state.sync.editsSent = 3;
    h.editor.receive({ type: "editRangeApplied", undone: true, totalLines: 10, caretLine: 1, caretCol: 0, rev: 2, seen: 1 });
    expect([h.state.caret.head, h.state.lines.totalLines]).toEqual([{ line: 50, col: 2 }, 60]);
  });

  it("lets editing go on once the awaited range edit is answered", () => {
    const h = readyHarness(100, ["abc"]);
    h.state.sync.rangeReplyWanted = 7;
    h.state.sync.editsSent = 1;
    h.editor.receive({ type: "editRangeApplied", requestId: 7, undone: false, totalLines: 99, caretLine: 0, caretCol: 1, rev: 0, seen: 1 });
    expect([h.state.sync.rangeReplyWanted, h.state.lines.totalLines, h.state.caret.head]).toEqual([0, 99, { line: 0, col: 1 }]);
  });

  it("shows a host error", () => {
    const h = editorHarness();
    h.editor.receive({ type: "error", message: "boom" });
    expect(h.status.status).toBe(formatText(webviewText.error, "boom"));
  });

  it("ignores a message it does not know", () => {
    const h = editorHarness();
    expect(() => h.editor.receive(JSON.parse('{"type":"later"}'))).not.toThrow();
  });
});

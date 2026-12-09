import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { editorHarness, numberedLines, readyHarness } from "./editor-harness";

const ready = { type: "ready", totalLines: 100, totalBytes: 3 * 1024 * 1024, fileName: "f.txt", language: "plaintext" } as const;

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
    expect(h.host.ofType("replaceAll")).toEqual([{ type: "replaceAll", ...query, replacement: "omega" }]);
    expect(h.replace.locked).toBe(true);
    expect(h.replace.progress).toEqual({ percent: 0, label: formatText(webviewText.replacingPercentCount, "0.0", "0") });
  });

  it("draws the lines that land in view", () => {
    const h = readyHarness(100);
    const draws = h.lines.draws.length;
    h.editor.receive({ type: "lines", requestId: 1, start: 50, lines: ["far"] });
    expect(h.lines.draws).toHaveLength(draws);
    h.editor.receive({ type: "lines", requestId: 1, start: 0, lines: numberedLines(12) });
    expect(h.lines.draws).toHaveLength(draws + 1);
    expect(h.state.lines.get(3)).toBe("line 3");
  });

  it("asks again for an invalidated line", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "invalidate", line: 3 });
    expect(h.host.posted).toEqual([{ type: "requestLines", start: 3, end: 4, requestId: 2 }]);
  });

  it("follows the host's line count after a range edit, and refetches after an undo", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "editRangeApplied", requestId: 9, undone: false, totalLines: 120 });
    expect(h.viewport.spacer).toBe(120 * 18);
    expect(h.host.posted).toEqual([]);
    h.state.search.hits.fill(0, 50, [{ line: 1, column: 0, length: 1, index: 0 }]);
    h.editor.receive({ type: "editRangeApplied", requestId: 9, undone: true, totalLines: 120 });
    expect(h.state.lines.get(0)).toBeUndefined();
    expect(h.state.search.hits.on(1)).toBeUndefined();
    expect(h.host.ofType("requestLines")).toEqual([{ type: "requestLines", start: 0, end: 12, requestId: 2 }]);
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

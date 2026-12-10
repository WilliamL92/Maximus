import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { numberedLines, readyHarness } from "./editor-harness";

describe("SaveController", () => {
  it("asks the host to save", () => {
    const h = readyHarness(10);
    h.editor.save.request();
    expect(h.host.posted).toEqual([{ type: "save" }]);
  });

  it("follows the host's modified mark", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "dirty", dirty: true });
    expect(h.status.dirty).toBe(webviewText.modified);
    h.editor.receive({ type: "dirty", dirty: false });
    expect(h.status.dirty).toBe("");
  });

  it("shows a save in progress", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    expect([h.status.saving, h.status.status]).toEqual([webviewText.saving, webviewText.saving]);
    h.editor.receive({ type: "saveProgress", bytesProcessed: 1, totalBytes: 3 });
    expect(h.status.saving).toBe(formatText(webviewText.savingPercent, "33.3"));
    h.editor.receive({ type: "saveProgress", bytesProcessed: 1, totalBytes: 0 });
    expect(h.status.saving).toBe(formatText(webviewText.savingPercent, "0.0"));
    h.editor.receive({ type: "saveStage", stage: "reindex" });
    expect(h.status.saving).toBe(webviewText.reindexing);
  });

  it("reloads the file the host read again after the save", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "dirty", dirty: true });
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.editor.receive({ type: "saved", totalLines: 80, totalBytes: 1024 * 1024, rev: 1, seen: 0 });
    expect([h.status.saving, h.status.dirty]).toEqual([null, ""]);
    expect(h.status.status).toBe(formatText(webviewText.saved, "1.0"));
    expect([h.viewport.spacer, h.lines.gutterFor, h.state.sync.rev]).toEqual([80 * 18, 80, 1]);
    expect(h.state.lines.get(0)).toBeUndefined();
    expect(h.host.ofType("requestLines")).toHaveLength(1);
  });

  it("keeps the lines shown and the carets' after a save of the same revision, read again in the background", () => {
    const h = readyHarness(100, numberedLines(12));
    h.state.lines.set(40, "far");
    h.state.lines.set(60, "caret");
    h.editor.caret.place({ line: 0, col: 0 }, false);
    h.state.carets.add({ fromLine: 60, fromCol: 0, toLine: 60, toCol: 1 });
    h.editor.receive({ type: "saved", totalLines: 100, totalBytes: 1024, rev: 0, seen: 0 });
    expect([3, 11, 40, 60].map((line) => h.state.lines.get(line))).toEqual(["line 3", "line 11", undefined, "caret"]);
    expect(h.state.carets.multiple).toBe(true);
    expect(h.host.ofType("requestLines")).toEqual([{ type: "requestLines", start: 0, end: 12, requestId: 2 }]);
  });

  it("keeps its own line count when edits crossed the save on the wire", () => {
    const h = readyHarness(100, numberedLines(12));
    h.state.sync.editsSent = 1;
    h.editor.receive({ type: "saved", totalLines: 40, totalBytes: 1024, rev: 0, seen: 0 });
    expect(h.state.lines.totalLines).toBe(100);
  });

  it("shows a failed save", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.editor.receive({ type: "saveError", message: "denied" });
    expect(h.status.saving).toBeNull();
    expect(h.status.status).toBe(formatText(webviewText.saveError, "denied"));
  });
});

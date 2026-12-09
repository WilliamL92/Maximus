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

  it("reloads the saved file", () => {
    const h = readyHarness(100, numberedLines(12));
    h.editor.receive({ type: "dirty", dirty: true });
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.editor.receive({ type: "saved", totalLines: 80, totalBytes: 1024 * 1024 });
    expect([h.status.saving, h.status.dirty]).toEqual([null, ""]);
    expect(h.status.status).toBe(formatText(webviewText.saved, "1.0"));
    expect(h.viewport.spacer).toBe(80 * 18);
    expect(h.state.lines.get(0)).toBeUndefined();
    expect(h.host.ofType("requestLines")).toHaveLength(1);
  });

  it("shows a failed save", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.editor.receive({ type: "saveError", message: "denied" });
    expect(h.status.saving).toBeNull();
    expect(h.status.status).toBe(formatText(webviewText.saveError, "denied"));
  });
});

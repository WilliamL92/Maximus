import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { editorHarness, readyHarness } from "./editor-harness";

const saving = (percent: string) => formatText(webviewText.savingPercent, percent);
const indexing = (percent: string) => formatText(webviewText.indexingPercent, percent);
const done = { percent: 100, label: webviewText.done };

describe("FileProgress", () => {
  it("leaves a quick save off the bar, so the text stays where it is", () => {
    const h = readyHarness(10);
    h.progress.shown = null;
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.editor.receive({ type: "saveProgress", bytesProcessed: 10, totalBytes: 10 });
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 10, totalBytes: 10, linesIndexed: 2 });
    h.editor.receive({ type: "saved", totalLines: 10, totalBytes: 10, rev: 0, seen: 0 });
    h.scheduler.advance(1000);
    expect([h.progress.visible, h.progress.shown]).toEqual([false, null]);
  });

  it("shows a save that lasts at its latest step, then Done for a moment", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "saveStart", totalBytes: 3000 });
    h.editor.receive({ type: "saveProgress", bytesProcessed: 4, totalBytes: 3000 });
    h.scheduler.advance(299);
    expect(h.progress.visible).toBe(false);
    h.scheduler.advance(1);
    expect([h.progress.visible, h.progress.shown?.label]).toEqual([true, saving("0.1")]);
    h.editor.receive({ type: "saveProgress", bytesProcessed: 1500, totalBytes: 3000 });
    expect(h.progress.shown).toEqual({ percent: 50, label: saving("50.0") });
    h.editor.receive({ type: "saved", totalLines: 10, totalBytes: 3000, rev: 0, seen: 0 });
    expect(h.progress.shown).toEqual(done);
    h.scheduler.advance(599);
    expect(h.progress.visible).toBe(true);
    h.scheduler.advance(1);
    expect(h.progress.visible).toBe(false);
  });

  it("follows the file read again after a save, the save's Done coming last", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.scheduler.advance(300);
    h.editor.receive({ type: "saveStage", stage: "reindex" });
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 5, totalBytes: 10, linesIndexed: 1 });
    expect(h.progress.shown?.label).toBe(indexing("50.0"));
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 10, totalBytes: 10, linesIndexed: 2 });
    expect(h.progress.shown).toEqual(done);
    h.scheduler.advance(500);
    h.editor.receive({ type: "saved", totalLines: 2, totalBytes: 10, rev: 1, seen: 0 });
    h.scheduler.advance(599);
    expect(h.progress.visible).toBe(true);
    h.scheduler.advance(1);
    expect(h.progress.visible).toBe(false);
  });

  it("shows an index read again from disk, which no ready ends", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 4, totalBytes: 8, linesIndexed: 1 });
    expect([h.progress.visible, h.progress.shown?.label]).toEqual([true, indexing("50.0")]);
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 8, totalBytes: 8, linesIndexed: 2 });
    expect(h.progress.shown).toEqual(done);
    h.scheduler.advance(600);
    expect(h.progress.visible).toBe(false);
  });

  it("shows a save at once while the bar is still on screen", () => {
    const h = editorHarness();
    h.editor.receive({ type: "ready", totalLines: 1, totalBytes: 10, fileName: "f.txt", language: "plaintext", rev: 0, seen: 0 });
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    expect(h.progress.shown?.label).toBe(saving("0.0"));
    h.scheduler.advance(600);
    expect(h.progress.visible).toBe(true);
  });

  it("takes the bar away when the save fails, or the index stops short", () => {
    const h = readyHarness(10);
    h.editor.receive({ type: "saveStart", totalBytes: 10 });
    h.scheduler.advance(300);
    expect(h.progress.visible).toBe(true);
    h.editor.receive({ type: "saveError", message: "denied" });
    expect(h.progress.visible).toBe(false);
    h.editor.receive({ type: "indexing", state: "progress", bytesRead: 4, totalBytes: 8, linesIndexed: 1 });
    h.editor.receive({ type: "indexing", state: "stopped" });
    expect(h.progress.visible).toBe(false);
  });
});

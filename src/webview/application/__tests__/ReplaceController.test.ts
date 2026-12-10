import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { Harness, numberedLines, readyHarness } from "./editor-harness";

const query = { query: "alpha", isRegex: false, caseSensitive: true, wholeWord: false };

function confirming(): Harness {
  const h = readyHarness(100, numberedLines(12));
  h.search.input = query;
  h.editor.replace.run();
  return h;
}

describe("ReplaceController", () => {
  it("asks the host to confirm a Replace All", () => {
    const h = confirming();
    expect(h.host.posted).toEqual([{ type: "confirmReplaceAll", ...query, replacement: "omega" }]);
    expect([h.replace.busy, h.replace.note]).toEqual([true, webviewText.confirming]);
    h.editor.replace.run();
    expect(h.host.posted).toHaveLength(1);
  });

  it("needs a query", () => {
    const h = readyHarness(100);
    h.editor.replace.run();
    expect(h.host.posted).toEqual([]);
  });

  it("locks editing at the first progress of the rewrite, and shows it", () => {
    const h = confirming();
    expect([h.replace.locked, h.state.replaceLocked]).toEqual([false, false]);
    h.editor.receive({ type: "replaceProgress", bytesProcessed: 1, totalBytes: 4, replacements: 1234 });
    expect([h.replace.locked, h.state.replaceLocked, h.replace.busy]).toEqual([true, true, true]);
    expect(h.replace.progress).toEqual({
      percent: 25,
      label: formatText(webviewText.replacingPercentCount, "25.0", (1234).toLocaleString()),
    });
    expect(h.replace.note).toBe("");
    h.editor.receive({ type: "replaceProgress", bytesProcessed: 0, totalBytes: 0, replacements: 0 });
    expect(h.replace.progress).toEqual({ percent: 0, label: formatText(webviewText.replacingPercentCount, "0.0", "0") });
  });

  it("reloads the rewritten file and searches it again", () => {
    const h = confirming();
    h.status.dirty = webviewText.modified;
    h.host.clear();
    h.editor.receive({ type: "replaceDone", replacements: 4321, totalLines: 90, totalBytes: 2 * 1024 * 1024, rev: 1, seen: 0 });
    expect([h.replace.busy, h.replace.locked, h.replace.progress]).toEqual([false, false, null]);
    expect(h.replace.note).toBe(formatText(webviewText.replacements, (4321).toLocaleString()));
    expect(h.status.status).toBe(formatText(webviewText.savedAfterReplace, "2.0"));
    expect(h.status.dirty).toBe("");
    expect([h.viewport.spacer, h.state.sync.rev, h.state.lines.get(0)]).toEqual([90 * 18, 1, undefined]);
    expect(h.host.posted.map((request) => request.type)).toEqual(["requestLines", "search"]);
  });

  it("keeps its line count when edits crossed the answer on the wire", () => {
    const h = confirming();
    h.state.sync.editsSent = 2;
    h.editor.receive({ type: "replaceDone", replacements: 1, totalLines: 90, totalBytes: 0, rev: 1, seen: 1 });
    expect(h.state.lines.totalLines).toBe(100);
  });

  it("does not search again without a query", () => {
    const h = confirming();
    h.search.input = { ...query, query: "" };
    h.host.clear();
    h.editor.receive({ type: "replaceDone", replacements: 0, totalLines: 100, totalBytes: 0, rev: 0, seen: 0 });
    expect(h.host.ofType("search")).toEqual([]);
  });

  it("frees the bar on an error or a cancel", () => {
    const h = confirming();
    h.editor.receive({ type: "replaceError", message: "disk full" });
    expect([h.replace.busy, h.replace.note]).toEqual([false, ""]);
    expect(h.status.status).toBe(formatText(webviewText.replaceError, "disk full"));
    h.editor.replace.run();
    h.editor.receive({ type: "replaceCancelled" });
    expect([h.replace.busy, h.replace.locked, h.replace.note]).toEqual([false, false, ""]);
  });
});

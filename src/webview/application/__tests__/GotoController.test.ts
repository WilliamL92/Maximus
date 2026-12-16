import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { webviewText } from "../../../protocol/webview-text";
import { editorHarness, numberedLines, readyHarness } from "./editor-harness";

describe("GotoController", () => {
  it("opens only once the file is indexed, on the caret's line", () => {
    const idle = editorHarness();
    idle.editor.goto.open();
    expect(idle.goto.opened).toBe(false);
    const h = readyHarness(12345, numberedLines(12));
    h.editor.caret.place({ line: 4, col: 0 }, false);
    h.editor.goto.open();
    expect([h.editor.goto.isOpen(), h.goto.input]).toEqual([true, "5"]);
    expect(h.goto.placeholder).toBe(formatText(webviewText.gotoPlaceholder, (12345).toLocaleString()));
  });

  it("opens empty without a caret", () => {
    const h = readyHarness(0);
    h.editor.goto.open();
    expect(h.goto.input).toBe("");
  });

  it("hints where the input leads", () => {
    const h = readyHarness(100);
    h.goto.input = "7:2";
    h.editor.goto.showHint();
    expect(h.goto.hint).toBe(formatText(webviewText.gotoLineColumn, "7", "2"));
  });

  it("goes to a line and column, centered", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.editor.goto.open();
    h.goto.input = "500:4";
    h.editor.goto.apply();
    expect(h.goto.opened).toBe(false);
    expect(h.viewport.focused).toBe(1);
    expect(h.state.anchors.anchorLine).toBe(499);
    expect(h.state.caret.head).toEqual({ line: 499, col: 3 });
    expect(h.lines.lastDraw).toEqual([492, 506]);
  });

  it("opens when VS Code passes Ctrl+G on, keeping what was typed if open", () => {
    const h = readyHarness(1000, numberedLines(12));
    h.editor.receive({ type: "openGoto" });
    expect([h.goto.opened, h.goto.input]).toEqual([true, "1"]);
    h.goto.input = "19";
    h.editor.receive({ type: "openGoto" });
    expect([h.goto.opened, h.goto.input, h.goto.focused]).toEqual([true, "19", 1]);
  });

  it("stays open on an invalid or empty input", () => {
    const h = readyHarness(100);
    h.editor.goto.open();
    h.goto.input = "  ";
    h.editor.goto.apply();
    expect([h.goto.opened, h.goto.hint]).toEqual([true, ""]);
    h.goto.input = "x";
    h.editor.goto.apply();
    expect([h.goto.opened, h.goto.hint]).toEqual([true, webviewText.gotoInvalid]);
    h.editor.goto.close();
    expect([h.goto.opened, h.viewport.focused]).toEqual([false, 1]);
  });
});

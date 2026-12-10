import { describe, expect, it } from "vitest";
import { webviewText } from "../../../protocol/webview-text";
import { editorHarness, Harness, readyHarness } from "./editor-harness";

function press(h: Harness, key: string, mods: { shiftKey?: boolean; ctrlKey?: boolean } = {}): boolean {
  const event = { key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
  return h.editor.keyboard.onKeyDown(event, false);
}

describe("EditController", () => {
  it("types into the caret's line", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.editor.caret.place({ line: 1, col: 1 }, false);
    expect(press(h, "X")).toBe(true);
    expect(h.host.posted).toEqual([{ type: "edit", line: 1, content: "dXef", prev: "def", rev: 0 }]);
    expect(h.state.caret.head).toEqual({ line: 1, col: 2 });
    expect(h.status.dirty).toBe(webviewText.modified);
  });

  it("splits a line on Enter, shown before the host answers", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.state.search.hits.fill(0, 2, [{ line: 2, column: 0, length: 1, index: 0 }]);
    h.editor.caret.place({ line: 1, col: 1 }, false);
    expect(press(h, "Enter")).toBe(true);
    expect(h.host.posted).toEqual([
      { type: "editRange", fromLine: 1, fromCol: 1, toLine: 1, toCol: 1, replacement: "\n", requestId: 2, rev: 0, expectFrom: "def" },
    ]);
    expect([h.state.lines.get(1), h.state.lines.get(2), h.state.lines.get(3)]).toEqual(["d", "ef", "ghi"]);
    expect(h.state.lines.totalLines).toBe(4);
    expect(h.viewport.spacer).toBe(4 * 18);
    expect(h.state.caret.head).toEqual({ line: 2, col: 0 });
    expect(h.state.search.hits.on(2)).toBeUndefined();
  });

  it("replaces the selection with what is typed", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.editor.caret.place({ line: 0, col: 3 }, true);
    press(h, "Tab");
    expect(h.host.posted[0]).toMatchObject({ type: "editRange", fromLine: 0, fromCol: 1, toCol: 3, replacement: "\t" });
    expect(h.state.lines.get(0)).toBe("a\t");
  });

  it("fetches an uncached line before typing into it", () => {
    const h = readyHarness(100, ["abc"]);
    h.state.caret.head = { line: 50, col: 0 };
    expect(press(h, "x")).toBe(false);
    // Id 2 went to the window lines the ready answer left out.
    expect(h.host.posted).toEqual([{ type: "requestLines", start: 50, end: 51, requestId: 3 }]);
  });

  it("deletes backward and forward", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.editor.caret.place({ line: 1, col: 2 }, false);
    expect(press(h, "Backspace")).toBe(true);
    expect(h.state.caret.head).toEqual({ line: 1, col: 1 });
    expect(press(h, "Delete")).toBe(true);
    // Shift+Delete is VS Code's Cut on Windows: its cut event deletes.
    expect(press(h, "Delete", { shiftKey: true })).toBe(false);
    expect(h.host.posted).toEqual([
      { type: "edit", line: 1, content: "df", prev: "def", rev: 0 },
      { type: "edit", line: 1, content: "d", prev: "df", rev: 0 },
    ]);
    expect(h.state.caret.head).toEqual({ line: 1, col: 1 });
    expect(h.scheduler.pendingFrames).toBe(1);
  });

  it("joins lines across a line break", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.editor.caret.place({ line: 1, col: 0 }, false);
    press(h, "Backspace");
    expect(h.state.lines.get(0)).toBe("abcdef");
    expect(h.state.caret.head).toEqual({ line: 0, col: 3 });
    press(h, "End");
    press(h, "Delete");
    expect(h.state.lines.get(0)).toBe("abcdefghi");
    expect(h.state.lines.totalLines).toBe(1);
    expect(press(h, "Delete")).toBe(true);
    expect(h.host.ofType("editRange")).toHaveLength(2);
  });

  it("asks for the line a deletion needs, and consumes the key", () => {
    const h = readyHarness(100, ["abc"]);
    h.state.caret.head = { line: 50, col: 0 };
    expect(press(h, "Backspace")).toBe(true);
    expect(h.host.ofType("requestLines")).toEqual([{ type: "requestLines", start: 50, end: 51, requestId: 3 }]);
  });

  it("types at the end of a line the caret was put past", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.state.caret.head = { line: 0, col: 40 };
    press(h, "X");
    press(h, "Backspace");
    expect(h.host.ofType("edit").map((edit) => edit.content)).toEqual(["abcX", "abc"]);
  });

  it("sends what the ends of a range held, and the current revision", () => {
    const h = readyHarness(3, ["abc", "def", "ghi"]);
    h.state.sync.rev = 4;
    h.editor.caret.place({ line: 0, col: 3 }, false);
    press(h, "Delete");
    expect(h.host.ofType("editRange")).toEqual([
      { type: "editRange", fromLine: 0, fromCol: 3, toLine: 1, toCol: 0, replacement: "", requestId: 2, rev: 4, expectFrom: "abc", expectTo: "def" },
    ]);
    expect(h.state.sync.editsSent).toBe(1);
  });

  it("waits for the answer of a range edit it could not show", () => {
    const h = readyHarness(100, ["abc"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.editor.caret.place({ line: 60, col: 1 }, true);
    press(h, "x");
    const sent = h.host.ofType("editRange");
    expect(sent).toHaveLength(1);
    expect(h.state.sync.rangeReplyWanted).toBe(sent[0].requestId);
    expect(press(h, "y")).toBe(true);
    expect(h.host.ofType("editRange")).toHaveLength(1);
    expect(h.host.ofType("edit")).toEqual([]);
  });

  it("refuses edits during a Replace All and before indexing", () => {
    const h = readyHarness(3, ["abc"]);
    h.state.replaceLocked = true;
    expect(press(h, "x")).toBe(false);
    expect(press(h, "Delete")).toBe(false);
    expect(h.host.posted).toEqual([]);
    expect(press(editorHarness(), "x")).toBe(false);
  });
});

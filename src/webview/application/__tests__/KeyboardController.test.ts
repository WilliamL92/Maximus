import { describe, expect, it } from "vitest";
import { KeyPress } from "../NavigationKeys";
import { editorHarness, Harness, numberedLines, readyHarness } from "./editor-harness";

function key(name: string, mods: Partial<KeyPress> = {}): KeyPress {
  return { key: name, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
}

function press(h: Harness, name: string, mods: Partial<KeyPress> = {}, inField = false): boolean {
  return h.editor.keyboard.onKeyDown(key(name, mods), inField);
}

describe("KeyboardController", () => {
  it("opens the bars on their shortcuts", () => {
    const h = editorHarness();
    expect(press(h, "f", { ctrlKey: true })).toBe(true);
    expect([h.search.opened, h.search.withReplace]).toEqual([true, false]);
    expect(press(h, "F", { metaKey: true, shiftKey: true })).toBe(true);
    expect(h.search.withReplace).toBe(true);
    expect(press(h, "h", { ctrlKey: true })).toBe(true);
    expect(press(h, "g", { ctrlKey: true })).toBe(true);
    expect(h.goto.opened).toBe(false);
  });

  it("saves on Ctrl+S", () => {
    const h = readyHarness(10);
    expect(press(h, "s", { ctrlKey: true })).toBe(true);
    expect(h.host.posted).toEqual([{ type: "save" }]);
  });

  it("selects all, unless an input has the focus", () => {
    const h = readyHarness(3, ["a", "b", "c"]);
    expect(press(h, "a", { ctrlKey: true }, true)).toBe(false);
    expect(h.state.caret.range()).toBeNull();
    expect(press(h, "A", { ctrlKey: true })).toBe(true);
    expect(h.state.caret.range()).toEqual({ fromLine: 0, fromCol: 0, toLine: 2, toCol: 1 });
    expect(press(editorHarness(), "a", { ctrlKey: true })).toBe(false);
  });

  it("selects the caret's line on Ctrl+L, unless an input has the focus", () => {
    const h = readyHarness(3, ["a", "b", "c"]);
    expect(press(h, "l", { ctrlKey: true }, true)).toBe(false);
    expect(h.state.caret.range()).toBeNull();
    expect(press(h, "l", { metaKey: true })).toBe(true);
    expect(h.state.caret.range()).toEqual({ fromLine: 0, fromCol: 0, toLine: 1, toCol: 0 });
  });

  it("closes the open bar on Escape, search first", () => {
    const h = readyHarness(10);
    h.editor.search.open(false);
    h.editor.goto.open();
    expect(press(h, "Escape")).toBe(false);
    expect([h.search.opened, h.goto.opened]).toEqual([false, true]);
    expect(press(h, "Escape")).toBe(false);
    expect(h.goto.opened).toBe(false);
  });

  it("leaves keys alone before indexing and in an input", () => {
    expect(press(editorHarness(), "ArrowDown")).toBe(false);
    const h = readyHarness(100, numberedLines(12));
    expect(press(h, "ArrowDown", {}, true)).toBe(false);
    expect(h.state.caret.head).toEqual({ line: 0, col: 0 });
  });

  it("moves the caret with the arrows, Shift extending", () => {
    const h = readyHarness(100, numberedLines(12));
    expect(press(h, "ArrowDown")).toBe(true);
    expect(press(h, "ArrowRight", { shiftKey: true })).toBe(true);
    expect(h.state.caret.range()).toEqual({ fromLine: 1, fromCol: 0, toLine: 1, toCol: 1 });
    press(h, "ArrowLeft");
    press(h, "ArrowUp");
    expect(h.state.caret.head).toEqual({ line: 0, col: 0 });
  });

  it("pages by the view's height less a line", () => {
    const h = readyHarness(100, numberedLines(12));
    press(h, "PageDown");
    expect(h.state.caret.head?.line).toBe(9);
    press(h, "PageUp");
    expect(h.state.caret.head?.line).toBe(0);
  });

  it("goes home and to the end, Ctrl reaching the file's ends", () => {
    const h = readyHarness(100, numberedLines(12));
    press(h, "End");
    expect(h.state.caret.head).toEqual({ line: 0, col: 6 });
    press(h, "Home");
    expect(h.state.caret.head).toEqual({ line: 0, col: 0 });
    press(h, "End", { ctrlKey: true });
    expect(h.state.caret.head?.line).toBe(99);
    press(h, "Home", { ctrlKey: true });
    expect(h.state.caret.head).toEqual({ line: 0, col: 0 });
  });

  it("puts a caret at the top of the view for the first key", () => {
    const h = readyHarness(100, numberedLines(12));
    h.state.caret.head = null;
    h.state.firstVisible = 7;
    press(h, "ArrowRight");
    expect(h.state.caret.head).toEqual({ line: 7, col: 1 });
  });

  it("types printable keys only", () => {
    const h = readyHarness(3, ["abc"]);
    expect(press(h, "F2")).toBe(false);
    expect(press(h, "z", { ctrlKey: true })).toBe(false);
    expect(press(h, "x", { altKey: true })).toBe(false);
    expect(press(h, "é")).toBe(true);
    expect(h.state.lines.get(0)).toBe("éabc");
  });
});

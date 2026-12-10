import { describe, expect, it } from "vitest";
import { KeyPress } from "../NavigationKeys";
import { editorHarness, Harness, readyHarness } from "./editor-harness";

function press(h: Harness, key: string, mods: Partial<KeyPress> = {}, inField = false): boolean {
  return h.editor.keyboard.onKeyDown({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods }, inField);
}

const ctrlD = (h: Harness): boolean => press(h, "d", { ctrlKey: true });
const sel = (line: number, from: number, to: number) => ({ fromLine: line, fromCol: from, toLine: line, toCol: to });
const selections = (h: Harness) => h.state.carets.all().map((caret) => caret.range());

/** A file of 1000 lines, its first two cached; "foo" selected on line 0
 *  and the host asked for the next one. */
function askingHost(): { h: Harness; requestId: number } {
  const h = readyHarness(1000, ["foo", "bar"]);
  h.editor.caret.place({ line: 0, col: 1 }, false);
  ctrlD(h);
  h.host.clear();
  ctrlD(h);
  const [request] = h.host.ofType("findNext");
  return { h, requestId: request.requestId };
}

describe("NextMatchController", () => {
  it("selects the word at the caret, then adds its next whole word matches, case and all", () => {
    const h = readyHarness(4, ["foo foobar", "Foo foo", "x", "foo"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    expect(ctrlD(h)).toBe(true);
    expect([selections(h), h.state.carets.wordSearch]).toEqual([[sel(0, 0, 3)], true]);
    ctrlD(h);
    ctrlD(h);
    expect(selections(h)).toEqual([sel(0, 0, 3), sel(1, 4, 7), sel(3, 0, 3)]);
    // Every match is selected: the next press finds the first one again.
    expect(ctrlD(h)).toBe(true);
    expect(selections(h)).toHaveLength(3);
    expect(h.host.ofType("findNext")).toEqual([]);
  });

  it("follows the search bar's toggles for a selection made by hand", () => {
    const h = readyHarness(3, ["ab xab", "AB ab", "x"]);
    h.editor.caret.place({ line: 0, col: 0 }, false);
    h.editor.caret.place({ line: 0, col: 2 }, true);
    ctrlD(h);
    ctrlD(h);
    h.search.input = { ...h.search.input, caseSensitive: true, wholeWord: true };
    ctrlD(h);
    expect(selections(h)).toEqual([sel(0, 0, 2), sel(0, 4, 6), sel(1, 0, 2), sel(1, 3, 5)]);
  });

  it("asks the host past the cached lines, and shows the match it finds", () => {
    const { h, requestId } = askingHost();
    expect(h.host.ofType("findNext")).toEqual([
      { type: "findNext", requestId, query: "foo", caseSensitive: true, wholeWord: true, fromLine: 2, fromCol: 0, untilLine: 0, untilCol: 0 },
    ]);
    expect(ctrlD(h)).toBe(true);
    expect(h.host.ofType("findNext")).toHaveLength(1);
    h.editor.receive({ type: "nextMatch", requestId, match: { line: 500, col: 2, length: 3 } });
    expect(selections(h)).toEqual([sel(0, 0, 3), sel(500, 2, 5)]);
    expect(h.viewport.top).toBeGreaterThan(400 * 18);
  });

  it("shows a match below the view at the top of the file, and leaves the view still for one in it", () => {
    const h = readyHarness(100, ["foo", ...Array.from({ length: 8 }, () => "x"), "foo", "x", "foo"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    ctrlD(h);
    ctrlD(h);
    expect(h.state.anchors.anchorLine).toBe(-1);
    ctrlD(h);
    expect(selections(h)).toEqual([sel(0, 0, 3), sel(9, 0, 3), sel(11, 0, 3)]);
    expect(h.state.anchors.anchorLine).toBe(11);
  });

  it("drops an answer the carets or the text moved on from", () => {
    const moved = askingHost();
    moved.h.editor.caret.place({ line: 1, col: 1 }, false);
    moved.h.editor.receive({ type: "nextMatch", requestId: moved.requestId, match: { line: 500, col: 0, length: 3 } });
    expect(moved.h.state.carets.multiple).toBe(false);
    const undone = askingHost();
    undone.h.editor.receive({ type: "invalidate", line: 900, rev: 4, seen: 0 });
    undone.h.editor.receive({ type: "nextMatch", requestId: undone.requestId, match: { line: 500, col: 0, length: 3 } });
    expect(undone.h.state.carets.multiple).toBe(false);
    const stale = askingHost();
    stale.h.editor.receive({ type: "nextMatch", requestId: stale.requestId + 1, match: { line: 500, col: 0, length: 3 } });
    stale.h.editor.receive({ type: "nextMatch", requestId: stale.requestId, match: null });
    expect(stale.h.state.carets.multiple).toBe(false);
  });

  it("stops the host's search when pressed for other carets", () => {
    const { h } = askingHost();
    h.editor.caret.place({ line: 1, col: 0 }, false);
    ctrlD(h);
    expect(h.host.ofType("cancelFindNext")).toHaveLength(1);
    expect(selections(h)).toEqual([sel(1, 0, 3)]);
  });

  it("drops the added carets on Escape, then leaves the key alone", () => {
    const h = readyHarness(1000, ["foo foo", "bar"]);
    h.editor.caret.place({ line: 0, col: 0 }, false);
    ctrlD(h);
    ctrlD(h);
    ctrlD(h);
    expect(press(h, "Escape")).toBe(true);
    expect(selections(h)).toEqual([sel(0, 0, 3)]);
    expect(h.host.ofType("cancelFindNext")).toHaveLength(1);
    expect(press(h, "Escape")).toBe(false);
  });

  it("leaves Ctrl+D alone in an input, with Shift, and before the file is ready", () => {
    const h = readyHarness(2, ["foo", "x"]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    expect(press(h, "d", { ctrlKey: true }, true)).toBe(false);
    expect(press(h, "D", { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(selections(h)).toEqual([null]);
    expect(ctrlD(editorHarness())).toBe(false);
  });

  it("finds nothing for a selection over several lines, a caret off words or a pending edit", () => {
    const h = readyHarness(3, ["foo", "foo", " "]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.editor.caret.place({ line: 1, col: 1 }, true);
    expect(ctrlD(h)).toBe(true);
    expect(h.state.carets.multiple).toBe(false);
    h.editor.caret.place({ line: 2, col: 1 }, false);
    expect(ctrlD(h)).toBe(true);
    expect(selections(h)).toEqual([null]);
    h.editor.caret.place({ line: 0, col: 1 }, false);
    h.state.sync.rangeReplyWanted = 9;
    expect(ctrlD(h)).toBe(true);
    expect(selections(h)).toEqual([null]);
  });
});

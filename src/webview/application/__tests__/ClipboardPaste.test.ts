import { describe, expect, it } from "vitest";
import { maxClipboardLength } from "../../../protocol/clipboard";
import { Harness, numberedLines, readyHarness } from "./editor-harness";

const at = (line: number, col: number) => ({ line, col });
const caretAt = (line: number, col: number) => ({ fromLine: line, fromCol: col, toLine: line, toCol: col });
const heads = (h: Harness) => h.state.carets.all().map((caret) => caret.head);
const linesOf = (h: Harness) => Array.from({ length: h.state.lines.totalLines }, (_, line) => h.state.lines.get(line));

function ready(count: number, caret: [number, number]): Harness {
  const h = readyHarness(count, numberedLines(count));
  h.editor.caret.place(at(...caret), false);
  h.host.clear();
  return h;
}

describe("paste", () => {
  it("pastes at the caret as typed text, line breaks made line feeds", () => {
    const h = ready(2, [0, 4]);
    h.editor.clipboard.paste("A\r\nB", null);
    expect(linesOf(h)).toEqual(["lineA", "B 0", "line 1"]);
    expect(h.host.ofType("editRange").map(({ replacement }) => replacement)).toEqual(["A\nB"]);
    expect(h.state.caret.head).toEqual(at(1, 1));
    h.editor.clipboard.paste("xy", null);
    expect(h.host.ofType("edit").map(({ content }) => content)).toEqual(["Bxy 0"]);
  });

  it("pastes a line copied with no selection above the caret's line, the caret moving down with it", () => {
    const h = ready(3, [1, 3]);
    const copied = h.editor.clipboard.copy(false);
    h.editor.caret.place(at(2, 5), false);
    h.editor.clipboard.paste(copied?.text ?? "", null);
    expect(linesOf(h)).toEqual(["line 0", "line 1", "line 1", "line 2"]);
    expect(h.state.caret.head).toEqual(at(3, 5));
  });

  it("reads how the text was copied from what an editor wrote next to it", () => {
    const h = ready(2, [1, 2]);
    h.editor.clipboard.paste("copied\n", { fromEmptySelection: true, multicursorText: null });
    expect(linesOf(h)).toEqual(["line 0", "copied", "line 1"]);
  });

  it("gives each caret its own text when the copy had as many carets", () => {
    const h = ready(3, [0, 0]);
    h.state.carets.add({ fromLine: 2, fromCol: 0, toLine: 2, toCol: 4 });
    h.state.caret.anchor = at(0, 0);
    h.state.caret.head = at(0, 4);
    const copied = h.editor.clipboard.copy(false);
    expect(copied?.meta.multicursorText).toEqual(["line", "line"]);
    h.editor.clipboard.paste("one\ntwo", { fromEmptySelection: false, multicursorText: ["one", "two"] });
    expect(linesOf(h)).toEqual(["one 0", "line 1", "two 2"]);
    expect(heads(h)).toEqual([at(0, 3), at(2, 3)]);
  });

  it("spreads one line per caret, or pastes the whole text at each", () => {
    const h = ready(3, [0, 0]);
    h.state.carets.add(caretAt(2, 0));
    h.editor.clipboard.paste("a\nb\n", null);
    expect(linesOf(h)).toEqual(["aline 0", "line 1", "bline 2"]);
    h.editor.clipboard.paste("!", null);
    expect(linesOf(h)).toEqual(["a!line 0", "line 1", "b!line 2"]);
  });

  it("refuses more text than the clipboard limit, at all the carets together", () => {
    const h = ready(3, [0, 0]);
    h.state.carets.add(caretAt(2, 0));
    h.editor.clipboard.paste("x".repeat(maxClipboardLength / 2 + 1), null);
    expect(h.status.status).toBe("Error: The text to paste is too large: 4 MB at most.");
    expect(h.host.posted).toEqual([]);
  });

  it("pastes nothing during a Replace All, nor an empty text", () => {
    const h = ready(2, [0, 0]);
    h.editor.clipboard.paste("", null);
    h.state.replaceLocked = true;
    h.editor.clipboard.paste("x", null);
    expect(h.host.posted).toEqual([]);
  });
});

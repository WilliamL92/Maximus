import { describe, expect, it } from "vitest";
import { Harness, numberedLines, readyHarness } from "./editor-harness";

const at = (line: number, col: number) => ({ line, col });
const caretAt = (line: number, col: number) => ({ fromLine: line, fromCol: col, toLine: line, toCol: col });

function select(h: Harness, from: [number, number], to: [number, number]): void {
  h.editor.caret.place(at(...from), false);
  h.editor.caret.place(at(...to), true);
  h.host.clear();
}

/** 100 lines, the first ten cached. */
function farSelection(): Harness {
  const h = readyHarness(100, numberedLines(10));
  select(h, [2, 1], [50, 2]);
  return h;
}

describe("copy", () => {
  it("copies the selection, or the caret's line with its line feed", () => {
    const h = readyHarness(3, numberedLines(3));
    select(h, [0, 1], [1, 3]);
    expect(h.editor.clipboard.copy(false)).toEqual({ text: "ine 0\nlin", meta: { fromEmptySelection: false, multicursorText: null } });
    h.editor.caret.place(at(2, 2), false);
    expect(h.editor.clipboard.copy(false)).toEqual({ text: "line 2\n", meta: { fromEmptySelection: true, multicursorText: null } });
    expect(h.host.posted).toEqual([]);
  });

  it("copies nothing without a caret, or before the file is ready", () => {
    const h = readyHarness(3, numberedLines(3));
    h.state.caret.head = null;
    expect(h.editor.clipboard.copy(false)).toBeNull();
    h.state.indexReady = false;
    h.editor.caret.place(at(0, 0), false);
    expect(h.editor.clipboard.copy(false)).toBeNull();
  });

  it("asks the host for lines the cache lacks: it writes the clipboard itself", () => {
    const h = farSelection();
    expect(h.editor.clipboard.copy(false)).toBeNull();
    const [request] = h.host.ofType("copy");
    expect(request).toEqual({ type: "copy", requestId: request.requestId, rev: 0, spans: [{ fromLine: 2, fromCol: 1, toLine: 50, toCol: 2 }], wholeLines: false });
    h.editor.receive({ type: "copied", requestId: request.requestId, outcome: "copied" });
    expect(h.host.ofType("editRange")).toEqual([]);
  });

  it("shows why a copy was refused", () => {
    const h = farSelection();
    h.editor.clipboard.copy(false);
    const requestId = h.host.ofType("copy")[0].requestId;
    h.editor.receive({ type: "copied", requestId: requestId + 1, outcome: "stale" });
    expect(h.status.status).not.toContain("copy");
    h.editor.receive({ type: "copied", requestId, outcome: "tooLarge" });
    expect(h.status.status).toBe("Error: The selection is too large to copy: 4 MB at most.");
    h.editor.clipboard.copy(false);
    h.editor.receive({ type: "copied", requestId: h.host.ofType("copy")[1].requestId, outcome: "stale" });
    expect(h.status.status).toBe("Error: The file changed during the copy: nothing was copied.");
  });

  it("leaves a copy to the host while one it makes is pending: it writes them in order", () => {
    const h = farSelection();
    h.editor.clipboard.copy(false);
    h.editor.caret.place(at(1, 0), false);
    expect(h.editor.clipboard.copy(false)).toBeNull();
    const [first, second] = h.host.ofType("copy");
    expect(second.spans).toEqual([{ fromLine: 1, fromCol: 0, toLine: 1, toCol: Number.MAX_SAFE_INTEGER }]);
    h.editor.receive({ type: "copied", requestId: first.requestId, outcome: "copied" });
    h.editor.receive({ type: "copied", requestId: second.requestId, outcome: "copied" });
    expect(h.editor.clipboard.copy(false)?.text).toBe("line 1\n");
  });

  it("refuses text past the cut of a line over 64 KB", () => {
    const h = readyHarness(1, ["abc …[line truncated]"]);
    h.editor.caret.place(at(0, 1), false);
    expect(h.editor.clipboard.copy(false)).toBeNull();
    expect(h.status.status).toBe("Error: Lines over 64 KB are shown cut short: only their shown part can be copied.");
  });
});

describe("cut", () => {
  it("deletes the selection it copied", () => {
    const h = readyHarness(3, numberedLines(3));
    select(h, [0, 1], [1, 3]);
    expect(h.editor.clipboard.copy(true)?.text).toBe("ine 0\nlin");
    expect([h.state.lines.get(0), h.state.lines.get(1)]).toEqual(["le 1", "line 2"]);
    expect(h.state.caret.head).toEqual(at(0, 1));
  });

  it("deletes the whole line of a caret selecting nothing, at every caret", () => {
    const h = readyHarness(4, numberedLines(4));
    h.editor.caret.place(at(1, 2), false);
    h.state.carets.add(caretAt(3, 0));
    expect(h.editor.clipboard.copy(true)?.text).toBe("line 1\nline 3\n");
    expect([0, 1].map((line) => h.state.lines.get(line))).toEqual(["line 0", "line 2"]);
    expect(h.state.lines.totalLines).toBe(2);
  });

  it("only copies during a Replace All", () => {
    const h = readyHarness(2, numberedLines(2));
    h.editor.caret.place(at(0, 0), false);
    h.state.replaceLocked = true;
    expect(h.editor.clipboard.copy(true)?.text).toBe("line 0\n");
    expect(h.state.lines.get(0)).toBe("line 0");
  });

  it("deletes once the host copied, unless the carets moved in between", () => {
    const h = farSelection();
    h.editor.clipboard.copy(true);
    h.editor.receive({ type: "copied", requestId: h.host.ofType("copy")[0].requestId, outcome: "copied" });
    expect(h.host.ofType("editRange").map(({ fromLine, fromCol, toLine, toCol, replacement }) => [fromLine, fromCol, toLine, toCol, replacement])).toEqual([
      [2, 1, 50, 2, ""],
    ]);
    const moved = farSelection();
    moved.editor.clipboard.copy(true);
    moved.editor.caret.place(at(0, 0), false);
    moved.editor.receive({ type: "copied", requestId: moved.host.ofType("copy")[0].requestId, outcome: "copied" });
    expect(moved.host.ofType("editRange")).toEqual([]);
  });

  it("copies the whole file through the host, its last line up to its end", () => {
    const h = readyHarness(100, numberedLines(10));
    h.editor.keyboard.onKeyDown({ key: "a", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }, false);
    h.editor.clipboard.copy(false);
    expect(h.host.ofType("copy")[0].spans).toEqual([{ fromLine: 0, fromCol: 0, toLine: 99, toCol: 1e9 }]);
  });
});

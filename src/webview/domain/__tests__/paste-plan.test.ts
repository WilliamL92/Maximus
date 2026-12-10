import { describe, expect, it } from "vitest";
import { pastedLength, planPaste } from "../paste-plan";

const caret = (line: number, col: number) => ({ fromLine: line, fromCol: col, toLine: line, toCol: col });
const lineCopy = { fromEmptySelection: true, multicursorText: null };

describe("planPaste, as VS Code pastes", () => {
  it("pastes at the caret, over its selection", () => {
    expect(planPaste("a\nb", [caret(0, 0)], null)).toEqual({ kind: "same", text: "a\nb" });
    expect(planPaste("a\nb\n", [caret(0, 0)], null)).toEqual({ kind: "same", text: "a\nb\n" });
  });

  it("puts a line copied with no selection above the line, at one caret or more", () => {
    expect(planPaste("line\n", [caret(3, 2)], lineCopy)).toEqual({ kind: "lines", text: "line\n" });
    expect(planPaste("line\n", [caret(3, 2), caret(5, 0)], lineCopy)).toEqual({ kind: "lines", text: "line\n" });
    expect(planPaste("two\nlines\n", [caret(3, 2)], lineCopy)).toEqual({ kind: "same", text: "two\nlines\n" });
  });

  it("gives each caret its own text, in file order, when the copy had as many carets", () => {
    const meta = { fromEmptySelection: false, multicursorText: ["one", "two\n2"] };
    expect(planPaste("one\ntwo\n2", [caret(9, 0), caret(1, 0)], meta)).toEqual({ kind: "each", texts: ["two\n2", "one"] });
  });

  it("spreads one line per caret when the text holds as many lines, a last line feed aside", () => {
    const carets = [caret(4, 0), caret(2, 1), caret(7, 3)];
    expect(planPaste("a\nb\nc\n", carets, null)).toEqual({ kind: "each", texts: ["b", "a", "c"] });
    expect(planPaste("a\nb\nc\n", carets, { fromEmptySelection: false, multicursorText: ["x", "y"] })).toEqual({ kind: "each", texts: ["b", "a", "c"] });
    expect(planPaste("a\nb", carets, null)).toEqual({ kind: "same", text: "a\nb" });
  });

  it("counts what a paste adds at all the carets", () => {
    expect(pastedLength({ kind: "same", text: "abc" }, 4)).toBe(12);
    expect(pastedLength({ kind: "lines", text: "ab\n" }, 2)).toBe(6);
    expect(pastedLength({ kind: "each", texts: ["a", "bcd"] }, 2)).toBe(4);
  });
});

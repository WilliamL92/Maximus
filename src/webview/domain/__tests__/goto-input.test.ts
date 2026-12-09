import { describe, expect, it } from "vitest";
import { webviewText } from "../../../protocol/webview-text";
import { gotoHint, gotoPosition, parseGoto } from "../goto-input";

describe("Go to Line input", () => {
  it("reads a line and an optional column", () => {
    expect(parseGoto("  ")).toEqual({ kind: "empty" });
    expect(parseGoto("12:x")).toEqual({ kind: "invalid" });
    expect(parseGoto(" 42 ")).toEqual({ kind: "target", line: 42, column: undefined });
    expect(parseGoto("7:03")).toEqual({ kind: "target", line: 7, column: "03" });
  });

  it("hints where the input leads", () => {
    const hint = (value: string) => gotoHint(parseGoto(value), 100, webviewText);
    expect(hint("")).toBe("");
    expect(hint("a")).toBe("invalid");
    expect(hint("0")).toBe("out of range");
    expect(hint("101")).toBe("out of range");
    expect(hint("42")).toBe("→ line 42");
    expect(hint("042:007")).toBe("→ line 42, col 007");
  });

  it("points at a 0-based position inside the file", () => {
    expect(gotoPosition({ kind: "target", line: 5, column: "3" }, 100)).toEqual({ line: 4, col: 2 });
    expect(gotoPosition({ kind: "target", line: 500, column: undefined }, 100)).toEqual({ line: 99, col: 0 });
    expect(gotoPosition({ kind: "target", line: 0, column: "0" }, 100)).toEqual({ line: 0, col: 0 });
  });
});

import { describe, expect, it } from "vitest";
import { maxClipboardLength } from "../../../protocol/clipboard";
import { normalizeBreaks, readCopyMeta, writeCopyMeta } from "../clipboard-data";

describe("the clipboard's text and VS Code's metadata", () => {
  it("makes every line break a line feed", () => {
    expect(normalizeBreaks("a\r\nb\rc\nd\r\n")).toBe("a\nb\nc\nd\n");
  });

  it("writes the metadata as VS Code's editor does, and reads it back", () => {
    const meta = { fromEmptySelection: false, multicursorText: ["a", "b"] };
    const written = writeCopyMeta(meta);
    expect(JSON.parse(written)).toEqual({ version: 1, isFromEmptySelection: false, multicursorText: ["a", "b"], mode: null });
    expect(readCopyMeta(written)).toEqual(meta);
  });

  it("reads VS Code's own, the pieces' line breaks made line feeds", () => {
    const data = JSON.stringify({ version: 1, isFromEmptySelection: true, multicursorText: ["x\r\ny", "z"], mode: "plaintext" });
    expect(readCopyMeta(data)).toEqual({ fromEmptySelection: true, multicursorText: ["x\ny", "z"] });
  });

  it("ignores what is not sound", () => {
    expect(readCopyMeta("")).toBeNull();
    expect(readCopyMeta("{not json")).toBeNull();
    expect(readCopyMeta("null")).toBeNull();
    expect(readCopyMeta(JSON.stringify({ version: 2, isFromEmptySelection: true }))).toBeNull();
    expect(readCopyMeta(JSON.stringify({ version: 1, isFromEmptySelection: "yes", multicursorText: ["a", 2] }))).toEqual({
      fromEmptySelection: false,
      multicursorText: null,
    });
    expect(readCopyMeta(" ".repeat(2 * maxClipboardLength + 2048))).toBeNull();
  });
});

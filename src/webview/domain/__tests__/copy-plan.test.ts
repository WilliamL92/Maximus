import { describe, expect, it } from "vitest";
import { lineEnd, maxClipboardLength } from "../../../protocol/clipboard";
import { planCopy } from "../copy-plan";
import { LineCache } from "../LineCache";
import { fill } from "./cache-fixture";

const mark = " …[cut]";
const caret = (line: number, col: number) => ({ fromLine: line, fromCol: col, toLine: line, toCol: col });
const span = (fromLine: number, fromCol: number, toLine: number, toCol: number) => ({ fromLine, fromCol, toLine, toCol });

function cacheOf(lines: readonly string[], start = 0): LineCache {
  const cache = new LineCache();
  cache.totalLines = start + lines.length + 100;
  fill(cache, start, lines);
  return cache;
}

const lines = cacheOf(["alpha", "beta gamma", "delta", "epsilon"]);

const line = (at: number) => span(at, 0, at, lineEnd);

describe("planCopy, as VS Code copies", () => {
  it("copies the line of a caret selecting nothing, with its line feed, to paste above a line", () => {
    expect(planCopy([caret(1, 3)], lines, mark)).toEqual({
      kind: "text",
      text: "beta gamma\n",
      meta: { fromEmptySelection: true, multicursorText: null },
      spans: [line(1)],
      wholeLines: true,
    });
  });

  it("copies the lines of several carets selecting nothing once each, in file order", () => {
    const plan = planCopy([caret(2, 0), caret(0, 1), caret(2, 4)], lines, mark);
    expect(plan).toMatchObject({ text: "alpha\ndelta\n", meta: { fromEmptySelection: false, multicursorText: null }, spans: [line(0), line(2)] });
  });

  it("copies a selection as it is, across lines", () => {
    expect(planCopy([span(0, 2, 2, 3)], lines, mark)).toEqual({
      kind: "text",
      text: "pha\nbeta gamma\ndel",
      meta: { fromEmptySelection: false, multicursorText: null },
      spans: [span(0, 2, 2, 3)],
      wholeLines: false,
    });
  });

  it("joins the selections of several carets, one text per caret", () => {
    const plan = planCopy([span(1, 5, 1, 10), span(0, 0, 0, 5)], lines, mark);
    expect(plan).toMatchObject({ text: "alpha\ngamma", meta: { fromEmptySelection: false, multicursorText: ["alpha", "gamma"] } });
  });

  it("takes the whole line of a caret selecting nothing among selections, unless a span before starts there", () => {
    const plan = planCopy([span(1, 0, 1, 4), caret(1, 7), caret(3, 2)], lines, mark);
    expect(plan).toMatchObject({ text: "beta\nepsilon", meta: { multicursorText: ["beta", "epsilon"] }, spans: [span(1, 0, 1, 4), line(3)] });
  });
});

describe("planCopy of what the cache cannot give", () => {
  it("leaves lines it lacks to the host, spans in file order, a whole line up to its end", () => {
    const far = cacheOf(["x"], 5000);
    expect(planCopy([caret(5000, 0), caret(10, 0)], far, mark)).toEqual({
      kind: "host",
      spans: [line(10), line(5000)],
      wholeLines: true,
    });
    expect(planCopy([span(4999, 2, 5000, 1)], far, mark)).toEqual({ kind: "host", spans: [span(4999, 2, 5000, 1)], wholeLines: false });
  });

  it("refuses text past the cut of a line over 64 KiB, but copies the part shown", () => {
    const cut = cacheOf([`abcdef${mark}`]);
    expect(planCopy([caret(0, 1)], cut, mark)).toEqual({ kind: "refused", why: "cutLine" });
    expect(planCopy([span(0, 0, 0, 7)], cut, mark)).toEqual({ kind: "refused", why: "cutLine" });
    expect(planCopy([span(0, 1, 0, 6)], cut, mark)).toMatchObject({ kind: "text", text: "bcdef" });
  });

  it("refuses more text than the clipboard limit, without reading every line", () => {
    const long = "x".repeat(1024 * 1024);
    const big = cacheOf([long, long, long, long, long]);
    expect(planCopy([span(0, 0, 4, 5)], big, mark)).toEqual({ kind: "refused", why: "tooLarge" });
    expect(planCopy([span(0, 0, 3, long.length)], big, mark)).toEqual({ kind: "refused", why: "tooLarge" });
    const plan = planCopy([span(0, 0, 3, long.length - 4)], big, mark);
    expect(plan.kind === "text" && plan.text.length).toBe(maxClipboardLength - 1);
  });
});

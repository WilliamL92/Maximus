import { describe, expect, it } from "vitest";
import { delimitedHtml, hitClass, plainHitsHtml } from "../line-html";

describe("line html", () => {
  it("colors the cells of a delimited line by turns", () => {
    expect(delimitedHtml("a,<b>", ",")).toBe(
      '<span class="hljs-number">a</span><span class="hljs-comment">,</span><span class="hljs-string">&lt;b&gt;</span>',
    );
  });

  it("shows a tab separator as an arrow", () => {
    expect(delimitedHtml("a\tb", "\t")).toBe(
      '<span class="hljs-number">a</span><span class="hljs-comment tab-mark">\t</span><span class="hljs-string">b</span>',
    );
  });

  it("marks the hits over the escaped plain text", () => {
    const hits = [
      { column: 0, length: 1, index: 4 },
      { column: 3, length: 2, index: 5 },
    ];
    const html = plainHitsHtml("<ab&cd", hits, { isCurrent: (hit) => hit.index === 5 });
    expect(html).toBe('<mark class="hit">&lt;</mark>ab<mark class="hit current">&amp;c</mark>d');
    expect(hitClass(false)).toBe("hit");
  });
});

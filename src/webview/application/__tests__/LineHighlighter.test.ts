import { describe, expect, it } from "vitest";
import { LineHighlighter } from "../LineHighlighter";
import { FakeSyntax } from "./fake-ports";

describe("LineHighlighter", () => {
  it("colors delimited files by cells", () => {
    const highlighter = new LineHighlighter(null);
    highlighter.setLanguage("psv");
    expect(highlighter.toHtml("a|b")).toBe(
      '<span class="hljs-number">a</span><span class="hljs-comment">|</span><span class="hljs-string">b</span>',
    );
    highlighter.setLanguage("tsv");
    expect(highlighter.toHtml("a\tb")).toContain('<span class="hljs-comment tab-mark">\t</span>');
  });

  it("escapes plain text, and any text without a highlighter", () => {
    expect(new LineHighlighter(new FakeSyntax()).toHtml("<a>")).toBe("&lt;a&gt;");
    const bare = new LineHighlighter(null);
    bare.setLanguage("js");
    expect(bare.toHtml("<a>")).toBe("&lt;a&gt;");
  });

  it("highlights a known language, looked up once", () => {
    const syntax = new FakeSyntax();
    const highlighter = new LineHighlighter(syntax);
    highlighter.setLanguage("js");
    expect(highlighter.toHtml("let")).toBe('<span class="hljs-keyword">let</span>');
    expect(highlighter.toHtml("boom")).toBe("boom");
    expect(syntax.lookups).toBe(1);
  });

  it("escapes a language the highlighter lacks", () => {
    const syntax = new FakeSyntax();
    const highlighter = new LineHighlighter(syntax);
    highlighter.setLanguage("cobol");
    expect(highlighter.toHtml("a&b")).toBe("a&amp;b");
    expect(highlighter.toHtml("c")).toBe("c");
    expect(syntax.lookups).toBe(1);
    highlighter.setLanguage("js");
    expect(highlighter.toHtml("x")).toBe('<span class="hljs-keyword">x</span>');
    expect(syntax.lookups).toBe(2);
  });
});

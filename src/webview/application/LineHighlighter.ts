import { escapeHtml } from "../../protocol/escape-html";
import { delimitedHtml } from "../domain/line-html";
import { SyntaxHighlighter } from "./ports/SyntaxHighlighter";

const separators = new Map([
  ["csv", ","],
  ["tsv", "\t"],
  ["psv", "|"],
]);

/** Colors one line at a time, never the whole file: the cost of a line stays
 *  bound to its own length. */
export class LineHighlighter {
  private language = "plaintext";
  /** The syntax's name for the language, looked up once; null when it has none. */
  private syntaxLanguage: string | null | undefined;

  constructor(private readonly syntax: SyntaxHighlighter | null) {}

  setLanguage(language: string): void {
    this.language = language;
    this.syntaxLanguage = undefined;
  }

  toHtml(line: string): string {
    const separator = separators.get(this.language);
    if (separator !== undefined) return delimitedHtml(line, separator);
    if (this.language === "plaintext" || !this.syntax) return escapeHtml(line);
    if (this.syntaxLanguage === undefined) {
      this.syntaxLanguage = this.syntax.supports(this.language) ? this.language : null;
    }
    if (!this.syntaxLanguage) return escapeHtml(line);
    try {
      return this.syntax.highlight(line, this.syntaxLanguage);
    } catch {
      return escapeHtml(line);
    }
  }
}

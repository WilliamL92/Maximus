export interface SyntaxHighlighter {
  supports(language: string): boolean;
  /** HTML with all of the line's text escaped; may throw on input it cannot parse. */
  highlight(line: string, language: string): string;
}

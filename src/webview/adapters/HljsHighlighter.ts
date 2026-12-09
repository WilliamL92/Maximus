import { SyntaxHighlighter } from "../application/ports/SyntaxHighlighter";

interface Hljs {
  getLanguage(name: string): unknown;
  highlight(code: string, options: { language: string; ignoreIllegals: boolean }): { value: string };
}

declare global {
  interface Window {
    hljs?: Hljs;
  }
}

/** highlight.js, loaded by the page before this script. */
export class HljsHighlighter implements SyntaxHighlighter {
  constructor(private readonly hljs: Hljs) {}

  /** The page's highlight.js; null when it did not load. */
  static fromPage(): HljsHighlighter | null {
    return window.hljs ? new HljsHighlighter(window.hljs) : null;
  }

  supports(language: string): boolean {
    return Boolean(this.hljs.getLanguage(language));
  }

  highlight(line: string, language: string): string {
    return this.hljs.highlight(line, { language, ignoreIllegals: true }).value;
  }
}

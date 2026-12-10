/** Text that Ctrl+D looks for, judged by the rules of the workers' literal
 *  search: letters folded for ASCII only, a word made of [A-Za-z0-9_]. The
 *  webview and the host share it, so they agree on every match. */
export interface LiteralRule {
  readonly needle: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
}

const wordChar = /\w/;

function foldAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

function isWordAt(text: string, index: number): boolean {
  return index >= 0 && index < text.length && wordChar.test(text[index]);
}

/** The column of the first match of `rule` in `text` that starts in
 *  [from, to); -1 when there is none. */
export function findLiteral(text: string, rule: LiteralRule, from: number, to = text.length): number {
  const { needle } = rule;
  if (needle.length === 0) return -1;
  const haystack = rule.caseSensitive ? text : foldAscii(text);
  const sought = rule.caseSensitive ? needle : foldAscii(needle);
  // A candidate turned down may overlap the next one, as in the workers.
  for (let at = haystack.indexOf(sought, from); at !== -1 && at < to; at = haystack.indexOf(sought, at + 1)) {
    if (!rule.wholeWord || (!isWordAt(text, at - 1) && !isWordAt(text, at + needle.length))) return at;
  }
  return -1;
}

export function matchesAt(text: string, rule: LiteralRule, col: number): boolean {
  return findLiteral(text, rule, col, col + 1) === col;
}

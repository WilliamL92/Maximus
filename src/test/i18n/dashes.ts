/** Punctuation that makes text read as machine-written: an em dash, a
 *  horizontal bar, an en dash anywhere but between two numbers, a hyphen
 *  standing alone between spaces. A comma, a colon, parentheses or a new
 *  sentence say the same. The prepaChess apps hold the same list
 *  (ADR 0008): change one, change all. */
const dashes: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
  ["an em dash", /—/u],
  ["a horizontal bar", /―/u],
  ["an en dash outside a number range", /(?<!\d)–|–(?!\d)/u],
  ["a hyphen used as a dash", /\s-\s/u],
];

/** The kinds of dash `text` uses as punctuation, none when it reads clean. */
export function dashesIn(text: string): string[] {
  return dashes.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

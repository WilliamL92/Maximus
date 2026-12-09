/**
 * Search / replace option types and the pure helpers that define the
 * *semantics* of a pattern and of a replacement template. The main thread
 * only builds the pattern source with them; compiling and running a
 * user-supplied regex happens in the workers, never on the extension host
 * thread.
 */

export interface SearchOptions {
  query: string;
  isRegex?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface ReplaceOptions extends SearchOptions {
  replacement: string;
}

/** Source and flags of the RegExp equivalent to `opts` (literal queries are
 *  escaped). Returns null for an empty query. */
export function matcherSource(opts: SearchOptions): { source: string; flags: string } | null {
  let q = opts.query;
  if (!q) return null;
  if (!opts.isRegex) q = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (opts.wholeWord) q = `\\b(?:${q})\\b`;
  return { source: q, flags: 'g' + (opts.caseSensitive ? '' : 'i') };
}

/**
 * Replacement template handed to `expandReplacement`. In "literal" mode
 * (non-regex) the `$` of the replacement are neutralized so they never
 * trigger the group syntax.
 */
export function replacementTemplate(opts: ReplaceOptions): string {
  return opts.isRegex ? opts.replacement : opts.replacement.replace(/\$/g, '$$$$');
}

/**
 * Reproduces standard String#replace semantics for the replacement template:
 * $$ -> $, $& -> full match, $1..$99 -> groups. Also supports $<name> if
 * named groups are present.
 */
export function expandReplacement(template: string, args: any[]): string {
  // args: [match, p1, p2, ..., offset, string, groups?]
  const match = args[0];
  // Locate groups: Node passes named groups as the last object argument.
  let groups: Record<string, string> | undefined;
  if (typeof args[args.length - 1] === 'object' && args[args.length - 1] !== null) {
    groups = args[args.length - 1];
  }
  // p1..pn = args[1 .. args.length - (groups?3:2) -1]
  const tailOffset = groups ? 3 : 2;
  const captures = args.slice(1, args.length - tailOffset);

  return template.replace(/\$(\$|&|\d{1,2}|<([^>]+)>)/g, (_m, what, named) => {
    if (what === '$') return '$';
    if (what === '&') return match;
    if (named) return (groups && groups[named]) ?? '';
    const n = parseInt(what, 10);
    if (n > 0 && n <= captures.length) return captures[n - 1] ?? '';
    return _m;
  });
}

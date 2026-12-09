/** Fills a replacement template the way String#replace does: `$$`, `$&`,
 *  `$1`…`$99` and `$<name>`. `args` are a replace callback's arguments. */
export function expandReplacement(template: string, args: unknown[]): string {
  const match = String(args[0]);
  const last = args[args.length - 1];
  const groups = typeof last === "object" && last !== null ? (last as Record<string, string | undefined>) : undefined;
  const captures = args.slice(1, args.length - (groups ? 3 : 2)) as Array<string | undefined>;
  return template.replace(/\$(\$|&|\d{1,2}|<([^>]+)>)/g, (whole, what: string, named: string | undefined) => {
    if (what === "$") return "$";
    if (what === "&") return match;
    if (named) return groups?.[named] ?? "";
    const n = parseInt(what, 10);
    if (n > 0 && n <= captures.length) return captures[n - 1] ?? "";
    return whole;
  });
}

/** A literal replacement must not expand: its `$` are doubled. */
export function replacementTemplate(replacement: string, isRegex: boolean): string {
  return isRegex ? replacement : replacement.replace(/\$/g, "$$$$");
}

/** One line after Replace All, and how many matches it replaced. */
export function replaceLine(line: string, matcher: RegExp, template: string): { text: string; count: number } {
  matcher.lastIndex = 0;
  if (!matcher.test(line)) return { text: line, count: 0 };
  matcher.lastIndex = 0;
  let count = 0;
  const text = line.replace(matcher, (...args: unknown[]) => {
    count++;
    return expandReplacement(template, args);
  });
  return { text, count };
}

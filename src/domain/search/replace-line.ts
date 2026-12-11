type Part = string | ((match: RegExpExecArray) => string);

const reference = /\$(\$|&|\d{1,2}|<([^>]+)>)/g;

function partOf(whole: string, what: string, named: string | undefined): Part {
  if (what === "$") return "$";
  if (what === "&") return (match) => match[0];
  if (named) return (match) => (match.groups as Record<string, string | undefined> | undefined)?.[named] ?? "";
  const n = parseInt(what, 10);
  return (match) => (n > 0 && n < match.length ? ((match[n] as string | undefined) ?? "") : whole);
}

/** Reads a replacement template once; the function returned fills it for
 *  one match, an `exec` result, the way String#replace does: `$$`, `$&`,
 *  `$1`…`$99` and `$<name>`. */
export function compileReplacement(template: string): (match: RegExpExecArray) => string {
  const parts: Part[] = [];
  let last = 0;
  reference.lastIndex = 0;
  for (let token = reference.exec(template); token !== null; token = reference.exec(template)) {
    if (token.index > last) parts.push(template.slice(last, token.index));
    parts.push(partOf(token[0], token[1], token[2]));
    last = token.index + token[0].length;
  }
  if (last < template.length) parts.push(template.slice(last));
  if (parts.every((part) => typeof part === "string")) {
    const fixed = parts.join("");
    return () => fixed;
  }
  return (match) => {
    let text = "";
    for (const part of parts) text += typeof part === "string" ? part : part(match);
    return text;
  };
}

/** A literal replacement must not expand: its `$` are doubled. */
export function replacementTemplate(replacement: string, isRegex: boolean): string {
  return isRegex ? replacement : replacement.replace(/\$/g, "$$$$");
}

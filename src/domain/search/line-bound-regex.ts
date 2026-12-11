/** Escapes that match neither a line feed nor a carriage return. */
const safeEscapes = new Set(["d", "w", "S", "b", "B", "t", "f", "v"]);
/** In a class, only escapes that stand for printable characters: a range
 *  between two of them can then never take in a control character. */
const safeClassEscapes = new Set(["d", "w", "S"]);
const punctuation = /^[!-/:-@[-`{-~]$/;

function isSafeEscape(next: string | undefined, allowed: ReadonlySet<string>): boolean {
  return next !== undefined && (allowed.has(next) || punctuation.test(next));
}

function classEnd(source: string, from: number): number {
  if (source[from] === "^") return -1;
  for (let i = from; i < source.length; i++) {
    const char = source[i];
    if (char === "]") return i + 1;
    if (char === "\\") {
      if (!isSafeEscape(source[i + 1], safeClassEscapes)) return -1;
      i++;
    } else if (char < " ") {
      return -1;
    }
  }
  return -1;
}

/** A negative or a backward look may see past the line: refused. */
function groupEnd(source: string, at: number): number {
  if (source[at + 1] !== "?") return at + 1;
  const kind = source[at + 2];
  if (kind === ":" || kind === "=") return at + 3;
  return kind === "<" && /[A-Za-z_$]/.test(source[at + 3] ?? "") ? at + 3 : -1;
}

function tokenEnd(source: string, at: number): number {
  const char = source[at];
  if (char === "\\") return isSafeEscape(source[at + 1], safeEscapes) ? at + 2 : -1;
  if (char === "[") return classEnd(source, at + 1);
  if (char === "(") return groupEnd(source, at);
  return char >= " " ? at + 1 : -1;
}

/** True when no match of `source` can hold a line feed or a carriage
 *  return, and each assertion that holds in a line alone still holds in
 *  that line inside a longer text, given `m`: run over many lines at once,
 *  it then matches in every line where it matches on its own, so the other
 *  lines can be skipped. Anything unsure counts as false. */
export function isLineBound(source: string): boolean {
  for (let i = 0; i < source.length; ) {
    i = tokenEnd(source, i);
    if (i < 0) return false;
  }
  return true;
}

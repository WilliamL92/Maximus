import { LineCache } from "../LineCache";

/** Puts `lines` in the cache from line `start`, as answers do. */
export function fill(cache: LineCache, start: number, lines: readonly string[]): void {
  lines.forEach((text, i) => cache.set(start + i, text));
}

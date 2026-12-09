const wordChar = /\w/;

/** The word around `col` as [start, end); empty when no word touches `col`. */
export function wordAround(text: string, col: number): { start: number; end: number } {
  let start = col;
  let end = col;
  while (start > 0 && wordChar.test(text[start - 1])) start--;
  while (end < text.length && wordChar.test(text[end])) end++;
  return { start, end };
}

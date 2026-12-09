/** Fills the `{0}`, `{1}`… of a catalogue message; an index without an
 *  argument stays as written. */
export function formatText(template: string, ...args: Array<string | number>): string {
  return template.replace(/\{(\d+)\}/g, (match, index: string) => {
    const value = args[Number(index)];
    return value === undefined ? match : String(value);
  });
}

export type Shortcut = "findReplace" | "find" | "goto" | "save" | "selectAll";

/** Keys pressed with Ctrl (or Cmd), as in VS Code. Save takes a lowercase s only. */
const shortcuts = new Map<string, Shortcut>([
  ["h", "findReplace"],
  ["H", "findReplace"],
  ["f", "find"],
  ["F", "find"],
  ["g", "goto"],
  ["G", "goto"],
  ["s", "save"],
  ["a", "selectAll"],
  ["A", "selectAll"],
]);

export function shortcutOf(key: string, mod: boolean, shift: boolean): Shortcut | null {
  if (!mod) return null;
  const shortcut = shortcuts.get(key) ?? null;
  // Ctrl+Shift+F opens the replace row too.
  return shift && shortcut === "find" ? "findReplace" : shortcut;
}

export type Shortcut = "findReplace" | "find" | "goto" | "save" | "selectAll" | "addNextMatch";

/** Keys pressed with Ctrl (or Cmd), as in VS Code. With Shift, Ctrl+S and
 *  Ctrl+D are VS Code's (Save As, the Run view): save takes a lowercase s
 *  only, Ctrl+D any case, Caps Lock on, but no Shift. */
const shortcuts = new Map<string, Shortcut>([
  ["h", "findReplace"],
  ["H", "findReplace"],
  ["f", "find"],
  ["F", "find"],
  ["g", "goto"],
  ["G", "goto"],
  ["s", "save"],
  ["d", "addNextMatch"],
  ["D", "addNextMatch"],
  ["a", "selectAll"],
  ["A", "selectAll"],
]);

export function shortcutOf(key: string, mod: boolean, shift: boolean): Shortcut | null {
  if (!mod) return null;
  const shortcut = shortcuts.get(key) ?? null;
  if (shift && shortcut === "addNextMatch") return null;
  // Ctrl+Shift+F opens the replace row too.
  return shift && shortcut === "find" ? "findReplace" : shortcut;
}

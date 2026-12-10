export type Shortcut = "findReplace" | "find" | "goto" | "save" | "selectAll" | "addNextMatch" | "selectLine";

/** Keys pressed with Ctrl (or Cmd), as in VS Code. With Shift, Ctrl+S,
 *  Ctrl+D and Ctrl+L are other VS Code commands (Save As, the Run view,
 *  Select All Occurrences): save takes a lowercase s only, Ctrl+D and
 *  Ctrl+L any case, Caps Lock on, but no Shift. */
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
  ["l", "selectLine"],
  ["L", "selectLine"],
]);

export function shortcutOf(key: string, mod: boolean, shift: boolean): Shortcut | null {
  if (!mod) return null;
  const shortcut = shortcuts.get(key) ?? null;
  if (shift && (shortcut === "addNextMatch" || shortcut === "selectLine")) return null;
  // Ctrl+Shift+F opens the replace row too.
  return shift && shortcut === "find" ? "findReplace" : shortcut;
}

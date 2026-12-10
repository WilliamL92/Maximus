import { EditOverlay } from "../overlay/EditOverlay";

/** What the save writes, in original lines, before offsets are known. */
export type SaveItem =
  | { kind: "insert"; line: number; lines: string[] }
  | { kind: "delete"; line: number; end: number }
  | { kind: "patch"; line: number; content: string };

const order = { insert: 0, delete: 1, patch: 2 };

/** Insertions merged per target line; a key past the end appends. */
function insertItems(overlay: EditOverlay, totalLines: number): SaveItem[] {
  const merged = new Map<number, string[]>();
  for (const key of overlay.insertionKeys()) {
    const lines = overlay.insertions.get(key);
    if (!lines || lines.length === 0) continue;
    const line = Math.max(0, Math.min(totalLines, key));
    const existing = merged.get(line);
    merged.set(line, existing ? existing.concat(lines) : lines);
  }
  return [...merged].map(([line, lines]) => ({ kind: "insert", line, lines }));
}

/** Deleted ranges, cut at the insertion points inside them: those lines
 *  are written at that exact offset. */
function deleteItems(overlay: EditOverlay, totalLines: number, insertLines: readonly number[]): SaveItem[] {
  const items: SaveItem[] = [];
  const deletions = overlay.deletions;
  let next = 0;
  for (let range = 0; range < deletions.rangeCount; range++) {
    let start = Math.max(0, deletions.startAt(range));
    const end = Math.min(totalLines, deletions.endAt(range));
    if (end <= start) continue;
    while (next < insertLines.length && insertLines[next] <= start) next++;
    for (; next < insertLines.length && insertLines[next] < end; next++) {
      items.push({ kind: "delete", line: start, end: insertLines[next] });
      start = insertLines[next];
    }
    items.push({ kind: "delete", line: start, end });
  }
  return items;
}

/** The overlay's edits in file order; at one line, insertions come first:
 *  they are written before it. A deletion wins over a patch. */
export function saveItems(overlay: EditOverlay, totalLines: number): SaveItem[] {
  const inserts = insertItems(overlay, totalLines);
  const deletes = deleteItems(overlay, totalLines, inserts.map((item) => item.line));
  const patches: SaveItem[] = [];
  for (const [line, content] of overlay.patches) {
    if (line >= 0 && line < totalLines && !overlay.isDeleted(line)) patches.push({ kind: "patch", line, content });
  }
  return [...inserts, ...deletes, ...patches].sort((a, b) => a.line - b.line || order[a.kind] - order[b.kind]);
}

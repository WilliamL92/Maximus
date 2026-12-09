import { ByteShift } from "../index/patch-sparse-index";
import { OverlaySnapshot } from "../overlay/EditOverlay";

export interface ByteEdit {
  origStart: number;
  origEnd: number;
  replacement: Uint8Array;
}

/** File order; at one offset an insertion (zero width) goes before the
 *  line it is inserted in front of. */
export function orderEdits(edits: readonly ByteEdit[]): ByteEdit[] {
  return [...edits].sort((a, b) => a.origStart - b.origStart || a.origEnd - a.origStart - (b.origEnd - b.origStart));
}

export function shiftsOf(edits: readonly ByteEdit[]): ByteShift[] {
  return edits.flatMap((edit) => {
    const deltaBytes = edit.replacement.length - (edit.origEnd - edit.origStart);
    return deltaBytes === 0 ? [] : [{ fromOffset: edit.origEnd, deltaBytes }];
  });
}

/** Only rewritten lines, none added, removed or split: every line feed
 *  stays, so the index can be shifted instead of rebuilt. */
export function keepsLineFeeds(snapshot: OverlaySnapshot): boolean {
  return (
    snapshot.deletions.length === 0 &&
    snapshot.insertions.length === 0 &&
    snapshot.patches.every(([, content]) => !content.includes("\n"))
  );
}

/** The bytes a rewritten line takes; the last line of a file without a
 *  final line feed gets none. */
export function patchedLineText(content: string, isBareLast: boolean): string {
  return isBareLast ? content : `${content}\n`;
}

export function insertedLinesText(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join("");
}

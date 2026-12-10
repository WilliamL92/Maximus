import { OverlaySnapshot } from "./EditOverlay";

/** Unsaved edits written for a hot exit, with what the file looked like. */
export interface BackupFile {
  size: number;
  mtimeMs: number;
  /** The sampled digest of the file the edits were made on. */
  digest: string;
  overlay: OverlaySnapshot;
}

const maxDigestLength = 128;

function isLine(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isPair(entry: unknown): entry is [unknown, unknown] {
  return Array.isArray(entry) && entry.length === 2;
}

function patchesOf(entries: unknown[]): Array<[number, string]> | undefined {
  const patches: Array<[number, string]> = [];
  for (const entry of entries) {
    if (!isPair(entry) || !isLine(entry[0]) || typeof entry[1] !== "string") return undefined;
    patches.push([entry[0], entry[1]]);
  }
  return patches;
}

function insertionsOf(entries: unknown[]): Array<[number, string[]]> | undefined {
  const insertions: Array<[number, string[]]> = [];
  for (const entry of entries) {
    if (!isPair(entry) || !isLine(entry[0]) || !Array.isArray(entry[1])) return undefined;
    const lines: unknown[] = entry[1];
    if (!lines.every((line) => typeof line === "string")) return undefined;
    insertions.push([entry[0], lines as string[]]);
  }
  return insertions;
}

function deletionsOf(entries: unknown[]): Array<[number, number]> | undefined {
  const deletions: Array<[number, number]> = [];
  for (const entry of entries) {
    if (!isPair(entry) || !isLine(entry[0]) || !isLine(entry[1]) || entry[1] <= entry[0]) return undefined;
    deletions.push([entry[0], entry[1]]);
  }
  return deletions;
}

function overlayOf(value: unknown): OverlaySnapshot | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { patches, insertions, deletions } = value as Record<string, unknown>;
  if (!Array.isArray(patches) || !Array.isArray(insertions) || !Array.isArray(deletions)) return undefined;
  const parsed = { patches: patchesOf(patches), insertions: insertionsOf(insertions), deletions: deletionsOf(deletions) };
  if (!parsed.patches || !parsed.insertions || !parsed.deletions) return undefined;
  return { patches: parsed.patches, insertions: parsed.insertions, deletions: parsed.deletions };
}

/** A backup is never applied on trust: an unknown format, a wrong type or
 *  a number out of range gives undefined. */
export function parseBackup(raw: string): BackupFile | undefined {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof data !== "object" || data === null) return undefined;
  const { v, size, mtimeMs, digest, overlay } = data as Record<string, unknown>;
  if (v !== 2 || !isLine(size) || typeof mtimeMs !== "number" || !Number.isFinite(mtimeMs)) return undefined;
  const edits = overlayOf(overlay);
  if (!edits) return undefined;
  const sampled = typeof digest === "string" && digest.length <= maxDigestLength ? digest : "";
  return { size, mtimeMs, digest: sampled, overlay: edits };
}

/** The edits are kept by line number: they apply only to the very file
 *  they were made on (same size, and same time or same samples), and only
 *  when every line they name exists. */
export function canRestore(backup: BackupFile, file: { size: number; mtimeMs: number; digest: string }, totalLines: number): boolean {
  if (backup.size !== file.size) return false;
  if (backup.mtimeMs !== file.mtimeMs && backup.digest !== file.digest) return false;
  const { patches, insertions, deletions } = backup.overlay;
  return (
    patches.every(([line]) => line < totalLines) &&
    insertions.every(([line]) => line <= totalLines) &&
    deletions.every(([, end]) => end <= totalLines)
  );
}

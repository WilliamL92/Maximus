import { describe, expect, it } from "vitest";
import { BackupFile, canRestore, parseBackup } from "../backup-file";

const overlay = { patches: [[1, "one"]], insertions: [[2, ["a", "b"]]], deletions: [[3, 5]] };
const valid = { v: 2, size: 100, mtimeMs: 1234.5, digest: "abc", overlay };

function raw(changes: Record<string, unknown>): string {
  return JSON.stringify({ ...valid, ...changes });
}

describe("parseBackup", () => {
  it("reads a backup of the current format", () => {
    expect(parseBackup(JSON.stringify(valid))).toEqual({ size: 100, mtimeMs: 1234.5, digest: "abc", overlay });
  });

  it("refuses what is not JSON, another version or a bad header", () => {
    expect(parseBackup("{")).toBeUndefined();
    expect(parseBackup("null")).toBeUndefined();
    expect(parseBackup(raw({ v: 1 }))).toBeUndefined();
    expect(parseBackup(raw({ size: -1 }))).toBeUndefined();
    expect(parseBackup(raw({ size: 1.5 }))).toBeUndefined();
    expect(parseBackup(raw({ mtimeMs: "now" }))).toBeUndefined();
    expect(parseBackup(raw({ mtimeMs: null }))).toBeUndefined();
  });

  it("refuses an overlay of the wrong shape", () => {
    expect(parseBackup(raw({ overlay: null }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, patches: {} } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, patches: [[-1, "x"]] } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, patches: [[1, 2]] } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, insertions: [[1, "x"]] } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, insertions: [[1, ["x", 2]]] } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, insertions: [[1]] } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, deletions: [[5, 5]] } }))).toBeUndefined();
    expect(parseBackup(raw({ overlay: { ...overlay, deletions: [[1, "2"]] } }))).toBeUndefined();
  });

  it("drops a digest that is not a short string", () => {
    expect(parseBackup(raw({ digest: 42 }))?.digest).toBe("");
    expect(parseBackup(raw({ digest: "x".repeat(129) }))?.digest).toBe("");
  });
});

describe("canRestore", () => {
  const backup = parseBackup(JSON.stringify(valid)) as BackupFile;
  const file = { size: 100, mtimeMs: 1234.5, digest: "abc" };

  it("applies to the very file, recognised by its time or its samples", () => {
    expect(canRestore(backup, file, 5)).toBe(true);
    expect(canRestore(backup, { ...file, mtimeMs: 9 }, 5)).toBe(true);
    expect(canRestore(backup, { ...file, digest: "other" }, 5)).toBe(true);
  });

  it("refuses another file", () => {
    expect(canRestore(backup, { ...file, size: 101 }, 5)).toBe(false);
    expect(canRestore(backup, { ...file, mtimeMs: 9, digest: "other" }, 5)).toBe(false);
  });

  it("refuses edits naming lines the file does not have", () => {
    expect(canRestore(backup, file, 4)).toBe(false);
    const insertion = { ...backup, overlay: { patches: [], insertions: [[3, ["x"]]], deletions: [] } } as BackupFile;
    expect(canRestore(insertion, file, 3)).toBe(true);
    expect(canRestore(insertion, file, 2)).toBe(false);
    const patch = { ...backup, overlay: { patches: [[2, "x"]], insertions: [], deletions: [] } } as BackupFile;
    expect(canRestore(patch, file, 2)).toBe(false);
  });
});

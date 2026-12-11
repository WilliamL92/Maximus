import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { copyFile, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { indexOf } from "../../../domain/index/__tests__/index-fixture";
import { EditOverlay, OverlaySnapshot } from "../../../domain/overlay/EditOverlay";
import { cloneTemp, TempCloner } from "../clone-temp";
import { FsOverlayWriter } from "../FsOverlayWriter";
import { tempPathFor, trackTemp } from "../temp-path";

const dir = mkdtempSync(join(tmpdir(), "maximus-save-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A clone made by copying: the bytes a file system clone would share. */
const copyingCloner: TempCloner = async (target) => {
  const tempPath = tempPathFor(target.path);
  trackTemp(tempPath);
  await copyFile(target.path, tempPath);
  return { tempPath, file: await open(tempPath, "r+") };
};
const noCloner: TempCloner = () => Promise.resolve(null);

const lines = Array.from({ length: 3000 }, (_, i) => `line ${i} ${"x".repeat(i % 50)}`);

/** The file as the edits describe it, line by line. */
function edited(original: string[], edits: OverlaySnapshot): string[] {
  const patches = new Map(edits.patches);
  const insertions = new Map(edits.insertions);
  const gone = (line: number): boolean => edits.deletions.some(([start, end]) => line >= start && line < end);
  return original.flatMap((content, line) => [...(insertions.get(line) ?? []), ...(gone(line) ? [] : [patches.get(line) ?? content])]);
}

let saves = 0;
async function save(text: string, edits: OverlaySnapshot, clone: TempCloner): Promise<{ bytes: string; outcome: unknown }> {
  const path = join(dir, `file-${saves++}.txt`);
  writeFileSync(path, text);
  const overlay = new EditOverlay();
  overlay.restore(edits);
  const outcome = await new FsOverlayWriter(clone).save(path, overlay, indexOf(text, 100), {});
  return { bytes: readFileSync(path, "latin1"), outcome };
}

const cases: Array<[string, OverlaySnapshot]> = [
  ["a line shortened near the end", { patches: [[2990, "short"]], insertions: [], deletions: [] }],
  ["a line made longer near the start", { patches: [[3, `longer ${"y".repeat(300)}`]], insertions: [], deletions: [] }],
  ["the last lines deleted", { patches: [], insertions: [], deletions: [[2990, 3000]] }],
  ["lines inserted, others deleted", { patches: [], insertions: [[1500, ["new a", "new b"]]], deletions: [[1600, 1650]] }],
  ["lines changed all over", { patches: [[10, "ten, longer than before"], [1000, ""], [2999, "end"]], insertions: [], deletions: [] }],
];

describe("FsOverlayWriter, with and without a clone", () => {
  for (const ending of ["\n", ""]) {
    const text = lines.join("\n") + ending;
    it.each(cases)(`writes the same file for %s (${ending ? "final line feed" : "no final line feed"})`, async (_name, edits) => {
      const plain = await save(text, edits, noCloner);
      const cloned = await save(text, edits, copyingCloner);
      expect(cloned).toEqual(plain);
      const expected = edited(lines, edits).join("\n");
      expect(plain.bytes.replace(/\n$/, "")).toBe(expected);
    });
  }

  it("writes the same file through the system's own clone, or its absence, and leaves no temporary file", async () => {
    const text = lines.join("\n");
    const [, edits] = cases[0];
    expect(await save(text, edits, cloneTemp)).toEqual(await save(text, edits, noCloner));
    expect(readdirSync(dir).filter((name) => name.includes(".maximus-tmp-"))).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { needleFinder } from "../NeedleFinder";

const fold = (byte: number): number => (byte >= 0x41 && byte <= 0x5a ? byte | 0x20 : byte);

/** Every match in [from, to) by a byte loop, ASCII letters folded. */
function byLoop(bytes: Buffer, needle: Buffer, from: number, to: number): number[] {
  const found: number[] = [];
  for (let i = from; i + needle.length <= to; i++) {
    let k = 0;
    while (k < needle.length && fold(bytes[i + k]) === fold(needle[k])) k++;
    if (k === needle.length) found.push(i);
  }
  return found;
}

function byFinder(bytes: Buffer, needle: Buffer, from: number, to: number): number[] {
  const finder = needleFinder(needle, true);
  finder.start(bytes, from, to);
  const found: number[] = [];
  for (let at = finder.next(from); at !== -1; at = finder.next(at + 1)) found.push(at);
  return found;
}

/** Filler with the needle, in mixed case, far apart and in a cluster: the
 *  finder decodes 32 KB at a time, so some matches straddle two pieces. */
function sample(needle: string): Buffer {
  const bytes = Buffer.alloc(140_000, "x");
  const cases = [needle, needle.toUpperCase(), needle.replace(/^./, (c) => c.toUpperCase())];
  for (let j = 1; j < 30; j++) bytes.write(cases[j % 3], j * 4_099 + (j % 5), "utf8");
  for (let j = 0; j < 40; j++) bytes.write(cases[j % 3], 70_000 + j * 7, "utf8");
  return bytes;
}

describe("needleFinder", () => {
  it("finds every match with ASCII case folded, across its pieces", () => {
    for (const text of ["alpha", "délta", "id=1"]) {
      const needle = Buffer.from(text);
      const bytes = sample(text);
      for (let from = 0; from < 40; from += 3) {
        expect(byFinder(bytes, needle, from, bytes.length)).toEqual(byLoop(bytes, needle, from, bytes.length));
      }
      expect(byFinder(bytes, needle, 0, 70_010)).toEqual(byLoop(bytes, needle, 0, 70_010));
    }
  });

  it("keeps a byte that is not an ASCII letter exact", () => {
    const bytes = Buffer.from("DÉLTA délta dÉlta");
    expect(byFinder(bytes, Buffer.from("délta"), 0, bytes.length)).toEqual([7]);
  });
});

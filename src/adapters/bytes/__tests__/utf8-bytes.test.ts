import { describe, expect, it } from "vitest";
import { utf16Units } from "../utf8-bytes";

const interesting = [0x00, 0x0a, 0x41, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xe1, 0xec, 0xed, 0xee, 0xef, 0xf0, 0xf1, 0xf3, 0xf4, 0xf5, 0xff];

describe("utf16Units", () => {
  it("counts what the decoder makes of any byte run, valid or not", () => {
    let state = 1;
    const pick = (n: number): number => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state % n;
    };
    const bytes = Buffer.alloc(600);
    for (let round = 0; round < 3000; round++) {
      for (let i = 0; i < bytes.length; i++) bytes[i] = interesting[pick(interesting.length)];
      const from = pick(40);
      const to = from + pick(round % 2 === 0 ? 300 : 560);
      expect(utf16Units(bytes, from, to)).toBe(bytes.toString("utf8", from, to).length);
    }
  });

  it("counts valid text of every width", () => {
    const text = "aé€😀日本語\u{10ffff}﻿z";
    const bytes = Buffer.from(text.repeat(40));
    for (const [from, to] of [[0, bytes.length], [0, 200], [1, 37], [5, 5]]) {
      expect(utf16Units(bytes, from, to)).toBe(bytes.toString("utf8", from, to).length);
    }
  });
});

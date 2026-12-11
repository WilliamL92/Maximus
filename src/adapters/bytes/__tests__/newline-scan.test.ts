import { describe, expect, it } from "vitest";
import { AnchorScanner } from "../AnchorScanner";
import { countNewlines } from "../newline-scan";
import { ScanBuffer } from "../ScanBuffer";

/** Bytes where one in `every` is a line feed, from a fixed seed. */
function sample(size: number, every: number, seed = 7): ScanBuffer {
  const buffer = new ScanBuffer(size);
  let state = seed;
  for (let i = 0; i < size; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    buffer.bytes[i] = state % every === 0 ? 0x0a : 0x20 + (state % 90);
  }
  return buffer;
}

function feedsOf(buffer: ScanBuffer, from: number, to: number): number[] {
  const feeds: number[] = [];
  for (let i = from; i < to; i++) if (buffer.bytes[i] === 0x0a) feeds.push(i);
  return feeds;
}

describe("countNewlines", () => {
  it("agrees with a byte loop at every alignment and density", () => {
    for (const every of [1, 2, 3, 40, 5000]) {
      const buffer = sample(20_000, every);
      for (const [from, to] of [[0, 20_000], [1, 19_999], [3, 17], [5, 6], [2, 4093], [4096, 4096]]) {
        expect(countNewlines(buffer, from, to)).toBe(feedsOf(buffer, from, to).length);
      }
    }
  });
});

describe("AnchorScanner", () => {
  it("keeps the start of the line after every step-th line feed, across chunks", () => {
    for (const every of [1, 2, 7, 60, 9000]) {
      const buffer = sample(14_000, every, every);
      const feeds = feedsOf(buffer, 0, 14_000);
      for (const step of [1, 2, 3, 5, 16, 1000]) {
        const scanner = new AnchorScanner(step);
        for (const [from, to] of [[0, 3], [3, 4097], [4097, 9011], [9011, 14_000]]) scanner.scan(buffer, from, to, 100);
        expect(scanner.count).toBe(feeds.length);
        expect(scanner.anchors).toEqual(feeds.filter((_, k) => (k + 1) % step === 0).map((at) => at + 101));
      }
    }
  });
});

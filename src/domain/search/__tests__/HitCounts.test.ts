import { describe, expect, it } from "vitest";
import { navigateHits } from "../hit-navigation";
import { HitCounts } from "../HitCounts";

/** Blocks of 2, 0, 0, 3, 0 and 1 hits. */
function counts(): HitCounts {
  return new HitCounts(Float64Array.of(2, 0, 0, 3, 0, 1), 7);
}

describe("HitCounts", () => {
  it("adds the blocks up and says how many hits come before each", () => {
    const hits = counts();
    expect([hits.total, hits.generation]).toEqual([6, 7]);
    expect([0, 1, 3, 4, 5].map((block) => hits.before(block))).toEqual([0, 2, 2, 5, 5]);
  });

  it("finds the block of every rank, empty blocks passed over", () => {
    const hits = counts();
    expect([0, 1, 2, 3, 4, 5].map((rank) => hits.blockOf(rank))).toEqual([0, 0, 3, 3, 3, 5]);
  });

  it("trims the empty blocks at both ends of a span", () => {
    const hits = counts();
    expect(hits.within(0, 5)).toEqual({ first: 0, last: 5 });
    expect(hits.within(1, 4)).toEqual({ first: 3, last: 3 });
    expect(hits.within(3, 9)).toEqual({ first: 3, last: 5 });
    expect(hits.within(1, 2)).toBeNull();
    expect(hits.within(4, 4)).toBeNull();
  });

  it("holds nothing for a file without hits", () => {
    const none = new HitCounts(new Float64Array(3), 1);
    expect(none.total).toBe(0);
    expect(none.within(0, 2)).toBeNull();
    expect(new HitCounts(new Float64Array(0), 1).total).toBe(0);
  });
});

describe("navigateHits", () => {
  it("goes to the ends", () => {
    expect(navigateHits(5, "first", 3)).toBe(0);
    expect(navigateHits(5, "last", 0)).toBe(4);
  });

  it("wraps around for next and previous", () => {
    expect(navigateHits(5, "next", 4)).toBe(0);
    expect(navigateHits(5, "next", 1)).toBe(2);
    expect(navigateHits(5, "prev", 0)).toBe(4);
    expect(navigateHits(5, "prev", 3)).toBe(2);
  });

  it("starts from an end when no hit is on screen", () => {
    expect(navigateHits(5, "next", -1)).toBe(0);
    expect(navigateHits(5, "prev", -1)).toBe(4);
  });

  it("clamps a direct index and ignores an unknown direction", () => {
    expect(navigateHits(5, "index", 1e9)).toBe(4);
    expect(navigateHits(5, "index", -1)).toBe(0);
    expect(navigateHits(5, "index", 2)).toBe(2);
    expect(navigateHits(5, "bogus", 3)).toBe(0);
  });
});

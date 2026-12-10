import { describe, expect, it } from "vitest";
import { navigateHits } from "../hit-navigation";
import { HitChunk, HitStore } from "../HitStore";

function chunk(hits: Array<[number, number, number]>, spare = 2, wide = false): HitChunk {
  const size = hits.length + spare;
  const lines = wide ? new Float64Array(size) : new Uint32Array(size);
  const cols = new Uint32Array(size);
  const lens = new Uint16Array(size);
  hits.forEach(([line, column, length], i) => {
    lines[i] = line;
    cols[i] = column;
    lens[i] = length;
  });
  return { lines, cols, lens, count: hits.length };
}

function sealedStore(): HitStore {
  const store = new HitStore();
  store.appendBatch(1, chunk([[10, 0, 2], [12, 4, 2]]));
  store.appendBatch(0, chunk([[1, 3, 5]]));
  store.appendBatch(0, chunk([[4, 0, 1], [4, 9, 1]]));
  store.seal();
  return store;
}

describe("HitStore", () => {
  it("joins chunks by worker, in file order", () => {
    const store = sealedStore();
    expect(store.count).toBe(5);
    expect([0, 1, 2, 3, 4].map((i) => store.at(i)?.line)).toEqual([1, 4, 4, 10, 12]);
    expect(store.at(1)).toEqual({ line: 4, column: 0, length: 1, index: 1 });
  });

  it("finds the hits of a line range, ends included", () => {
    const store = sealedStore();
    expect(store.hitsInRange(4, 10).map((hit) => hit.index)).toEqual([1, 2, 3]);
    expect(store.hitsInRange(5, 9)).toEqual([]);
    expect(store.hitsInRange(13, 20)).toEqual([]);
  });

  it("crosses batches, stops at the limit asked and refuses a reversed range", () => {
    const store = sealedStore();
    expect(store.hitsInRange(0, 20).map((hit) => hit.line)).toEqual([1, 4, 4, 10, 12]);
    expect(store.hitsInRange(0, 20, 2).map((hit) => hit.index)).toEqual([0, 1]);
    expect(store.hitsInRange(0, 20, -3)).toEqual([]);
    expect(store.hitsInRange(9, 4)).toEqual([]);
  });

  it("keeps line numbers past 4 billion", () => {
    const store = new HitStore();
    store.appendBatch(0, chunk([[2 ** 33, 1, 2]], 0, true));
    store.seal();
    expect(store.hitsInRange(2 ** 33, 2 ** 33)).toEqual([{ line: 2 ** 33, column: 1, length: 2, index: 0 }]);
  });

  it("ignores empty batches and batches after the seal", () => {
    const store = new HitStore();
    store.appendBatch(0, chunk([]));
    store.seal();
    store.appendBatch(0, chunk([[1, 1, 1]]));
    expect([store.count, store.truncated]).toEqual([0, false]);
    expect(store.hitsInRange(0, 5)).toEqual([]);
  });

  it("answers nothing before it is sealed or out of bounds", () => {
    const store = new HitStore();
    store.appendBatch(0, chunk([[1, 1, 1]]));
    expect(store.hitsInRange(0, 5)).toEqual([]);
    expect(store.at(0)).toBeNull();
    store.seal();
    store.seal();
    expect(store.at(-1)).toBeNull();
    expect(store.at(1)).toBeNull();
    expect(store.at(0.5)).toBeNull();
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

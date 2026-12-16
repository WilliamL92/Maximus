import { describe, expect, it } from "vitest";
import { SearchState } from "../SearchState";

const hit = (line: number, column: number, index: number) => ({ line, column, length: 2, index });

describe("SearchState", () => {
  it("tells the current hit from the others", () => {
    const search = new SearchState();
    expect(search.currentIndex).toBe(-1);
    expect(search.isCurrent({ column: 0, length: 1, index: 0 })).toBe(false);
    search.current = hit(3, 1, 7);
    expect(search.currentIndex).toBe(7);
    expect(search.isCurrent({ column: 1, length: 2, index: 7 })).toBe(true);
    expect(search.isCurrent({ column: 1, length: 2, index: 8 })).toBe(false);
  });

  it("resets the count, the current hit and the hit window", () => {
    const search = new SearchState();
    search.totalHits = 4;
    search.active = true;
    search.current = hit(0, 0, 0);
    search.hits.fill(0, 10, [hit(0, 0, 0)]);
    [search.searchId, search.rangeId, search.navId] = [5, 6, 7];
    search.reset();
    expect([search.totalHits, search.active, search.current]).toEqual([0, false, null]);
    expect([search.searchId, search.rangeId, search.navId]).toEqual([0, 0, 0]);
    expect(search.hits.on(0)).toBeUndefined();
    expect(search.hits.covers(0, 10)).toBe(false);
  });
});

describe("HitWindow", () => {
  it("groups the hits by line and covers its range", () => {
    const search = new SearchState();
    search.hits.fill(10, 50, [hit(12, 0, 0), hit(12, 5, 1), hit(20, 3, 2)]);
    expect(search.hits.on(12)).toEqual([
      { column: 0, length: 2, index: 0 },
      { column: 5, length: 2, index: 1 },
    ]);
    expect(search.hits.covers(10, 50)).toBe(true);
    expect(search.hits.covers(9, 50)).toBe(false);
    expect(search.hits.covers(10, 51)).toBe(false);
  });

  it("covers nothing for a range without bounds", () => {
    const search = new SearchState();
    search.hits.fill(undefined, undefined, []);
    expect(search.hits.covers(0, 0)).toBe(false);
  });

  it("keeps its hits drawn when forgotten, until the next fill", () => {
    const search = new SearchState();
    search.hits.fill(0, 9, [hit(1, 0, 0)]);
    search.hits.forget();
    expect(search.hits.covers(0, 9)).toBe(false);
    expect(search.hits.on(1)).toHaveLength(1);
  });
});

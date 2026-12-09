import { describe, expect, it } from "vitest";
import { HitStore } from "../../../domain/search/HitStore";
import { InvalidRegexError } from "../../../domain/search/matcher";
import { openSession } from "../../__tests__/fakes";
import { AbortFlag, SearchEngine, SearchListener } from "../../ports/SearchEngine";
import { QueryHits } from "../QueryHits";
import { RunSearch } from "../RunSearch";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };

function storeOf(lines: number[]): HitStore {
  const store = new HitStore();
  const count = lines.length;
  store.appendBatch(0, { lines: Int32Array.from(lines), cols: new Int32Array(count), lens: new Int16Array(count).fill(2), count });
  store.seal();
  return store;
}

function engineOf(run: (listener: SearchListener, abort: AbortFlag) => Promise<HitStore>): SearchEngine & { queries: unknown[] } {
  const queries: unknown[] = [];
  return {
    queries,
    search: async (_file, searched, listener, abort) => {
      queries.push(searched);
      return run(listener, abort);
    },
  };
}

describe("RunSearch", () => {
  it("streams a throttled count and gated progress, then keeps the hits", async () => {
    const { session, posted, context } = await openSession(["a"]);
    let now = 1000;
    const store = storeOf([0, 0]);
    const engine = engineOf(async (listener) => {
      listener.onCount(1);
      now = 1050;
      listener.onCount(2);
      now = 1080;
      listener.onCount(3);
      listener.onProgress(0, 1000);
      listener.onProgress(0, 1000);
      listener.onProgress(1000, 1000);
      return store;
    });
    await new RunSearch(context, engine, { now: () => now }).execute(query, 9);
    expect(engine.queries).toEqual([{ ...query, workers: 3 }]);
    expect(posted).toEqual([
      { type: "searchCount", requestId: 9, count: 1 },
      { type: "searchCount", requestId: 9, count: 3 },
      { type: "searchProgress", requestId: 9, bytesRead: 0, totalBytes: 1000 },
      { type: "searchProgress", requestId: 9, bytesRead: 1000, totalBytes: 1000 },
      { type: "searchDone", requestId: 9, totalHits: 2 },
    ]);
    expect(session.hits).toBe(store);
  });

  it("stops the search before it and drops one a newer search replaced", async () => {
    const { session, posted, context } = await openSession(["a"]);
    const previous = { aborted: false };
    session.searchAbort = previous;
    const engine = engineOf(async (listener) => {
      session.cancelSearch();
      listener.onCount(5);
      listener.onProgress(10, 10);
      return storeOf([0]);
    });
    await new RunSearch(context, engine, { now: () => 1e6 }).execute(query, 1);
    expect(previous.aborted).toBe(true);
    expect(posted).toEqual([]);
    expect(session.hits).toBeUndefined();
  });

  it("reports a search that fails", async () => {
    const { posted, context } = await openSession(["a"]);
    const engine = engineOf(async () => {
      throw new InvalidRegexError("unterminated group");
    });
    await new RunSearch(context, engine, { now: () => 0 }).execute(query, 1);
    expect(posted).toEqual([{ type: "error", message: "Search failed: Invalid regex: unterminated group" }]);
  });
});

describe("QueryHits", () => {
  it("answers the hits on the lines shown", async () => {
    const { session, posted } = await openSession(["a"]);
    session.hits = storeOf([1, 3, 8]);
    const hits = new QueryHits(session);
    hits.range(2, { lineFrom: 2, lineTo: 8 });
    hits.range(3, null);
    expect(posted).toEqual([
      {
        type: "hitsRange",
        requestId: 2,
        lineFrom: 2,
        lineTo: 8,
        hits: [
          { line: 3, column: 0, length: 2, index: 1 },
          { line: 8, column: 0, length: 2, index: 2 },
        ],
      },
      { type: "hitsRange", requestId: 3, hits: [] },
    ]);
  });

  it("answers no hits before any search", async () => {
    const { session, posted } = await openSession(["a"]);
    new QueryHits(session).range(1, { lineFrom: 0, lineTo: 5 });
    expect(posted).toEqual([{ type: "hitsRange", requestId: 1, lineFrom: 0, lineTo: 5, hits: [] }]);
  });

  it("moves between hits, and nowhere without any", async () => {
    const { session, posted } = await openSession(["a"]);
    const hits = new QueryHits(session);
    hits.navigate(1, "next", 0);
    session.hits = storeOf([]);
    hits.navigate(2, "next", 0);
    session.hits = storeOf([1, 3, 8]);
    hits.navigate(3, "next", 0);
    hits.navigate(4, "prev", -1);
    expect(posted).toEqual([
      { type: "hitNav", requestId: 1, hit: null, total: 0 },
      { type: "hitNav", requestId: 2, hit: null, total: 0 },
      { type: "hitNav", requestId: 3, hit: { line: 3, column: 0, length: 2, index: 1 }, total: 3 },
      { type: "hitNav", requestId: 4, hit: { line: 8, column: 0, length: 2, index: 2 }, total: 3 },
    ]);
  });
});

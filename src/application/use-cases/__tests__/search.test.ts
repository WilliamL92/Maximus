import { describe, expect, it } from "vitest";
import { AbortError } from "../../../domain/cancel/AbortFlag";
import { HitStore } from "../../../domain/search/HitStore";
import { InvalidRegexError } from "../../../domain/search/matcher";
import { FakeSearchEngine, storeOf } from "../../__tests__/fake-ports";
import { eventsOf, openSession } from "../../__tests__/fakes";
import { QueryHits } from "../QueryHits";
import { RunSearch } from "../RunSearch";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };

async function searching(lines: string[], run?: FakeSearchEngine["run"], now = () => 1e6) {
  const harness = await openSession(lines);
  const engine = new FakeSearchEngine(harness.file);
  engine.run = run;
  const search = new RunSearch(harness.context, engine, { now });
  const start = async (requestId: number) => {
    search.start(query, requestId);
    await harness.session.search?.done;
  };
  return { ...harness, engine, search, start };
}

describe("RunSearch", () => {
  it("streams a throttled count and gated progress, then keeps the hits", async () => {
    let now = 1000;
    const store = storeOf([0, 0]);
    const { session, posted, engine, start } = await searching(
      ["a"],
      async (listener) => {
        listener.onCount(1);
        now = 1050;
        listener.onCount(2);
        now = 1080;
        listener.onCount(3);
        listener.onProgress(0, 1000);
        listener.onProgress(0, 1000);
        listener.onProgress(1000, 1000);
        return store;
      },
      () => now,
    );
    await start(9);
    expect(engine.queries).toEqual([{ ...query, workers: 3 }]);
    expect(posted).toEqual([
      { type: "searchCount", requestId: 9, count: 1 },
      { type: "searchCount", requestId: 9, count: 3 },
      { type: "searchProgress", requestId: 9, bytesRead: 0, totalBytes: 1000 },
      { type: "searchProgress", requestId: 9, bytesRead: 1000, totalBytes: 1000 },
      { type: "searchDone", requestId: 9, totalHits: 2, truncated: false },
    ]);
    expect(session.hits).toBe(store);
  });

  it("says when the hits were cut at the limit", async () => {
    const { posted, start } = await searching(["a"], async () => storeOf([0], true));
    await start(1);
    expect(eventsOf(posted, "searchDone")).toEqual([{ type: "searchDone", requestId: 1, totalHits: 1, truncated: true }]);
  });

  it("stops the search before it and drops what it found", async () => {
    let release = (): void => undefined;
    const first = new Promise<HitStore>((resolve) => (release = () => resolve(storeOf([0]))));
    const { session, posted, engine, search } = await searching(["a"]);
    engine.run = async (listener, abort) => {
      if (engine.queries.length > 1) return storeOf([0, 0, 0]);
      abort.onAbort(() => listener.onCount(99));
      return first;
    };
    search.start(query, 1);
    const firstJob = session.search;
    await new Promise((resolve) => setTimeout(resolve, 0));
    search.start(query, 2);
    release();
    await firstJob?.done;
    await session.search?.done;
    expect(firstJob?.abort.aborted).toBe(true);
    expect(eventsOf(posted, "searchDone")).toEqual([{ type: "searchDone", requestId: 2, totalHits: 3, truncated: false }]);
  });

  it("reports a failed search and unsticks the progress, but not an aborted one", async () => {
    const { posted, engine, start } = await searching(["a"], async () => {
      throw new InvalidRegexError("unterminated group");
    });
    await start(1);
    engine.run = async () => {
      throw new AbortError();
    };
    await start(2);
    expect(posted).toEqual([
      { type: "error", message: "Search failed: Invalid regex: unterminated group" },
      { type: "searchDone", requestId: 1, totalHits: 0 },
    ]);
  });

  it("waits while the file is swapped, and runs for no closed document", async () => {
    const { session, engine, search } = await searching(["a"]);
    session.gate.close();
    search.start(query, 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.queries).toHaveLength(0);
    session.dispose();
    await session.search?.done;
    expect(engine.queries).toHaveLength(0);
  });
});

describe("QueryHits", () => {
  it("answers the hits on the lines shown, none for a bad span or before any search", async () => {
    const { session, posted } = await openSession(["a"]);
    const hits = new QueryHits(session);
    hits.range(1, { lineFrom: 0, lineTo: 5 });
    session.hits = storeOf([1, 3, 8]);
    hits.range(2, { lineFrom: 2, lineTo: 8 });
    hits.range(3, null);
    expect(posted).toEqual([
      { type: "hitsRange", requestId: 1, lineFrom: 0, lineTo: 5, hits: [] },
      { type: "hitsRange", requestId: 2, lineFrom: 2, lineTo: 8, hits: [1, 2].map((index) => ({ line: [1, 3, 8][index], column: 0, length: 2, index })) },
      { type: "hitsRange", requestId: 3, hits: [] },
    ]);
  });

  it("moves between hits, and nowhere without any", async () => {
    const { session, posted } = await openSession(["a"]);
    const hits = new QueryHits(session);
    hits.navigate(1, "next", 0);
    session.hits = storeOf([]);
    hits.navigate(2, "next", 0);
    session.hits = storeOf([1, 3, 8]);
    hits.navigate(3, "next", 0);
    session.hits = storeOf([1, 3, 8], true);
    hits.navigate(4, "prev", -1);
    expect(posted).toEqual([
      { type: "hitNav", requestId: 1, hit: null, total: 0 },
      { type: "hitNav", requestId: 2, hit: null, total: 0 },
      { type: "hitNav", requestId: 3, hit: { line: 3, column: 0, length: 2, index: 1 }, total: 3, truncated: false },
      { type: "hitNav", requestId: 4, hit: { line: 8, column: 0, length: 2, index: 2 }, total: 3, truncated: true },
    ]);
  });
});

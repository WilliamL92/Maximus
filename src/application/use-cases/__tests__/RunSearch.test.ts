import { describe, expect, it } from "vitest";
import { AbortError, AbortFlag } from "../../../domain/cancel/AbortFlag";
import { InvalidRegexError } from "../../../domain/search/matcher";
import { FakeSearchEngine } from "../../__tests__/fake-search-engine";
import { eventsOf, openSession } from "../../__tests__/fakes";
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
  it("streams a throttled count and gated progress, then keeps the counts", async () => {
    let now = 1000;
    const { session, posted, engine, start } = await searching(
      ["a", "b", "aa"],
      async (listener) => {
        listener.onCount(1);
        now = 1050;
        listener.onCount(2);
        now = 1080;
        listener.onCount(3);
        listener.onProgress(0, 1000);
        listener.onProgress(0, 1000);
        listener.onProgress(1000, 1000);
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
      { type: "searchDone", requestId: 9, totalHits: 3 },
    ]);
    expect(session.hitCounts?.total).toBe(3);
  });

  it("stops the search before it and drops what it found", async () => {
    let release = (): void => undefined;
    const { session, posted, engine, search } = await searching(["a"]);
    engine.run = async (listener, abort) => {
      if (engine.queries.length > 1) return;
      abort.onAbort(() => listener.onCount(99));
      await new Promise<void>((resolve) => (release = resolve));
    };
    search.start(query, 1);
    const firstJob = session.search;
    await new Promise((resolve) => setTimeout(resolve, 0));
    search.start(query, 2);
    release();
    await firstJob?.done;
    await session.search?.done;
    expect(firstJob?.abort.aborted).toBe(true);
    expect(eventsOf(posted, "searchCount")).toEqual([]);
    expect(eventsOf(posted, "searchDone")).toEqual([{ type: "searchDone", requestId: 2, totalHits: 1 }]);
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

  it("drops what a cancelled search found, and stops the reads it served", async () => {
    const { session, start } = await searching(["a"]);
    await start(1);
    const read = { abort: new AbortFlag(), done: Promise.resolve() };
    session.hitReads.add(read);
    session.cancelSearch();
    expect([session.hitCounts, read.abort.aborted]).toEqual([undefined, true]);
  });
});

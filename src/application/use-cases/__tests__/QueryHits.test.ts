import { describe, expect, it } from "vitest";
import { anchorsOf } from "../../../domain/index/SparseLineIndex";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };
/** Hits at (0, 0), (4, 0), (4, 1) and (5, 0): blocks of two lines hold 1, 0 and 3. */
const lines = ["a", "x", "x", "x", "aa", "a"];
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function searched() {
  const harness = await wiredSession(lines);
  const { session, file, useCases } = harness;
  session.index.install({ anchorLines: anchorsOf([0, 2, 4]), anchorOffsets: anchorsOf([0, 4, 8]), newlineCount: 6, size: file.size, endsWithNewline: true });
  useCases.runSearch.start(query, 1);
  await session.search?.done;
  return harness;
}

describe("QueryHits", () => {
  it("reads again only the blocks of the lines shown that hold hits", async () => {
    const { posted, searchEngine, useCases } = await searched();
    await useCases.queryHits.range(2, { lineFrom: 2, lineTo: 4 });
    await useCases.queryHits.range(3, { lineFrom: 2, lineTo: 3 });
    await useCases.queryHits.range(4, null);
    const onLine4 = [0, 1].map((column) => ({ line: 4, column, length: 1, index: column + 1 }));
    expect(eventsOf(posted, "hitsRange")).toEqual([
      { type: "hitsRange", requestId: 2, lineFrom: 2, lineTo: 4, hits: onLine4 },
      { type: "hitsRange", requestId: 3, lineFrom: 2, lineTo: 3, hits: [] },
      { type: "hitsRange", requestId: 4, hits: [] },
    ]);
    expect(searchEngine.picks.map((pick) => pick.blocks)).toEqual([{ first: 2, last: 2 }]);
  });

  it("steps from hit to hit, reading only the block of the one asked for", async () => {
    const { posted, searchEngine, useCases } = await searched();
    await useCases.queryHits.navigate(5, "first", -1);
    await useCases.queryHits.navigate(6, "next", 0);
    await useCases.queryHits.navigate(7, "prev", 0);
    expect(eventsOf(posted, "hitNav").map((event) => [event.hit, event.total])).toEqual([
      [{ line: 0, column: 0, length: 1, index: 0 }, 4],
      [{ line: 4, column: 0, length: 1, index: 1 }, 4],
      [{ line: 5, column: 0, length: 1, index: 3 }, 4],
    ]);
    expect(searchEngine.picks.map(({ blocks, skip }) => [blocks.first, skip])).toEqual([
      [0, 0],
      [2, 0],
      [2, 2],
    ]);
  });

  it("answers no hit before any search, nor from counts of an older index", async () => {
    const { session, posted, file, useCases } = await wiredSession(lines);
    await useCases.queryHits.navigate(1, "next", 0);
    await useCases.queryHits.range(2, { lineFrom: 0, lineTo: 5 });
    useCases.runSearch.start(query, 3);
    await session.search?.done;
    file.indexInto(session.index);
    await useCases.queryHits.navigate(4, "first", -1);
    expect(eventsOf(posted, "hitNav")).toEqual([
      { type: "hitNav", requestId: 1, hit: null, total: 0 },
      { type: "hitNav", requestId: 4, hit: null, total: 0 },
    ]);
    expect(eventsOf(posted, "hitsRange")).toEqual([{ type: "hitsRange", requestId: 2, lineFrom: 0, lineTo: 5, hits: [] }]);
  });

  it("waits for the search under way and for the file, then answers the latest question only", async () => {
    const { session, posted, searchEngine, useCases } = await wiredSession(lines);
    let finish = (): void => undefined;
    searchEngine.run = () => new Promise<void>((resolve) => (finish = resolve));
    useCases.runSearch.start(query, 1);
    const first = useCases.queryHits.range(2, { lineFrom: 0, lineTo: 5 });
    const second = useCases.queryHits.range(3, { lineFrom: 0, lineTo: 5 });
    await tick();
    session.gate.close();
    finish();
    await session.search?.done;
    await tick();
    expect(eventsOf(posted, "hitsRange")).toEqual([]);
    session.gate.open();
    await Promise.all([first, second]);
    expect(eventsOf(posted, "hitsRange").map((event) => [event.requestId, event.hits.length])).toEqual([[3, 4]]);
  });

  it("stops its reads for a rename, and lets a failed read reach the router", async () => {
    const { session, posted, searchEngine, useCases, files } = await searched();
    searchEngine.hold = new Promise(() => undefined);
    const held = useCases.queryHits.range(2, { lineFrom: 0, lineTo: 5 });
    await tick();
    expect(session.hitReads.size).toBe(1);
    await files.reacquire(await files.release());
    await held;
    expect([session.hitReads.size, eventsOf(posted, "hitsRange")]).toEqual([0, []]);
    await session.search?.done;
    searchEngine.hold = undefined;
    searchEngine.failure = new Error("EIO: read failed");
    await expect(useCases.queryHits.navigate(3, "first", -1)).rejects.toThrow("EIO");
  });
});

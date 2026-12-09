import { afterEach, describe, expect, it, vi } from "vitest";
import { eventsOf, openSession } from "../../__tests__/fakes";
import { IndexBuilder } from "../../ports/IndexBuilder";
import { OpenDocument } from "../OpenDocument";
import { ReadLines } from "../ReadLines";

function indexer(totalLines: number, progress: Array<[number, number, number]>): IndexBuilder & { workers: number[] } {
  const workers: number[] = [];
  return {
    workers,
    async build(_path, index, count, onProgress) {
      workers.push(count);
      for (const [bytesRead, totalBytes, linesIndexed] of progress) onProgress?.({ bytesRead, totalBytes, linesIndexed });
      index.totalLines = totalLines;
      index.totalBytes = 100;
    },
  };
}

const noSweep = { sweep: async () => undefined };

describe("OpenDocument", () => {
  afterEach(() => vi.useRealTimers());

  it("indexes once the webview listens, then announces the file", async () => {
    const { session, posted, context } = await openSession(["a", "b"]);
    await session.closeReader();
    const swept: string[] = [];
    const builder = indexer(2, [[0, 1000, 0], [0, 1000, 0], [500, 1000, 7], [1000, 1000, 9]]);
    const sweeper = { sweep: async (path: string) => void swept.push(path) };
    await new OpenDocument(context, builder, sweeper).execute(Promise.resolve());
    expect(swept).toEqual(["/files/sample.log"]);
    expect(builder.workers).toEqual([3]);
    expect(posted).toEqual([
      { type: "indexing", state: "start" },
      { type: "indexing", state: "progress", bytesRead: 0, totalBytes: 1000, linesIndexed: 0 },
      { type: "indexing", state: "progress", bytesRead: 500, totalBytes: 1000, linesIndexed: 7 },
      { type: "indexing", state: "progress", bytesRead: 1000, totalBytes: 1000, linesIndexed: 9 },
      { type: "ready", totalLines: 2, totalBytes: 100, fileName: "sample.log", language: "plaintext" },
    ]);
    expect(session.reader).toBeDefined();
  });

  it("starts after 3 s when the webview never says it is ready", async () => {
    vi.useFakeTimers();
    const { posted, context } = await openSession(["a"]);
    const run = new OpenDocument(context, indexer(1, []), noSweep).execute(new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(2999);
    expect(posted).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await run;
    expect(eventsOf(posted, "ready")).toHaveLength(1);
  });

  it("reports a file it cannot open", async () => {
    const { posted, context } = await openSession(["a"]);
    const failing: IndexBuilder = {
      build: async () => {
        throw new Error("ENOENT: no such file\n    at open");
      },
    };
    await new OpenDocument(context, failing, noSweep).execute(Promise.resolve());
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "Open failed: ENOENT: no such file" }]);
  });
});

describe("ReadLines", () => {
  it("sends the window asked for, edits applied", async () => {
    const { session, posted } = await openSession(["a", "b", "c"]);
    session.overlay.setLine(1, "B");
    session.overlay.insertAt(3, 0, ["d"]);
    await new ReadLines(session).execute(1, 4, 7);
    expect(posted).toEqual([{ type: "lines", requestId: 7, start: 1, lines: ["B", "c", "d"] }]);
  });

  it("stays silent while the file is closed", async () => {
    const { session, posted } = await openSession(["a"]);
    await session.closeReader();
    await new ReadLines(session).execute(0, 1, 1);
    expect(posted).toEqual([]);
  });
});

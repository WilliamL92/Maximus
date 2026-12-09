import { describe, expect, it } from "vitest";
import { eventsOf, openSession } from "../../__tests__/fakes";
import { OverlayWriter, SaveOutcome } from "../../ports/DocumentWriters";
import { IndexBuilder } from "../../ports/IndexBuilder";
import { SaveDocument } from "../SaveDocument";

function writerOf(outcome: SaveOutcome | Error): OverlayWriter & { saves: number } {
  const writer = {
    saves: 0,
    async save(_path: string, _overlay: unknown, _index: unknown, onProgress: (done: number, total: number) => void) {
      writer.saves++;
      onProgress(0, 100);
      onProgress(0, 100);
      onProgress(100, 100);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
    sizeOf: async () => 42,
  };
  return writer;
}

const rebuilder: IndexBuilder = {
  build: async (_path, index) => {
    index.totalLines = 7;
    index.totalBytes = 70;
  },
};

async function dirtySession() {
  const harness = await openSession(["a", "b"]);
  harness.session.overlay.setLine(0, "x");
  return harness;
}

describe("SaveDocument", () => {
  it("skips a document without edits", async () => {
    const { posted, context } = await openSession(["a"]);
    const writer = writerOf({ inPlace: true, shifts: null });
    await new SaveDocument(context, writer, rebuilder).execute();
    expect(writer.saves).toBe(0);
    expect(posted).toEqual([]);
  });

  it("keeps the index when the edits fit in place", async () => {
    const { session, readers, posted, context } = await dirtySession();
    const { totalBytes } = session.index;
    await new SaveDocument(context, writerOf({ inPlace: true, shifts: null }), rebuilder).execute();
    expect(posted).toEqual([
      { type: "saveStart", totalBytes },
      { type: "saveProgress", bytesProcessed: 0, totalBytes: 100 },
      { type: "saveProgress", bytesProcessed: 100, totalBytes: 100 },
      { type: "saved", totalLines: 2, totalBytes },
    ]);
    expect(session.overlay.isDirty()).toBe(false);
    expect([readers.opened, readers.closed]).toEqual([2, 1]);
  });

  it("shifts the index when only lines were rewritten", async () => {
    const { session, posted, context } = await dirtySession();
    session.index.eofOffset = 10;
    await new SaveDocument(context, writerOf({ inPlace: false, shifts: [{ fromOffset: 2, deltaBytes: 3 }] }), rebuilder).execute();
    expect(session.index.eofOffset).toBe(13);
    expect(eventsOf(posted, "saved")).toEqual([{ type: "saved", totalLines: 2, totalBytes: 42 }]);
  });

  it("rebuilds the index when lines were added or removed", async () => {
    const { posted, context } = await dirtySession();
    await new SaveDocument(context, writerOf({ inPlace: false, shifts: null }), rebuilder).execute();
    expect(eventsOf(posted, "saveStage")).toEqual([{ type: "saveStage", stage: "reindex" }]);
    expect(eventsOf(posted, "saved")).toEqual([{ type: "saved", totalLines: 7, totalBytes: 70 }]);
  });

  it("reports a failed save, keeps the edits and the file readable, and rethrows", async () => {
    const { session, posted, context } = await dirtySession();
    const failure = new Error("EPERM: operation not permitted\n    at rename");
    await expect(new SaveDocument(context, writerOf(failure), rebuilder).execute()).rejects.toBe(failure);
    expect(eventsOf(posted, "saveError")).toEqual([{ type: "saveError", message: "EPERM: operation not permitted" }]);
    expect(session.overlay.isDirty()).toBe(true);
    expect(await session.readOriginalLine(1)).toBe("b");
  });
});

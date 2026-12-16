import { describe, expect, it } from "vitest";
import { anchorsOf } from "../../../domain/index/SparseLineIndex";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const changedOnDisk =
  'The file was changed on disk by another program since it was opened, so the pending edits cannot be applied safely. Run "File: Revert File" to reload it.';

async function edited(lines: string[]) {
  const harness = await wiredSession(lines);
  await harness.useCases.editLine.execute({ line: 0, content: "EDITED" }, 0);
  harness.posted.length = 0;
  return harness;
}

describe("SaveDocument", () => {
  it("writes the edits, reads the file back, and tells the webview", async () => {
    const { session, file, posted, writer, settings, useCases } = await edited(["a", "b"]);
    settings.durable = true;
    await useCases.save.execute();
    expect(file.lines).toEqual(["EDITED", "b"]);
    expect(writer.saves[0].durable).toBe(true);
    // The index is read again from disk: its bar shows how far.
    expect(posted.map((event) => event.type)).toEqual(["saveStart", "saveProgress", "saveProgress", "saveStage", "indexing", "indexing", "saved"]);
    expect(eventsOf(posted, "indexing").pop()).toEqual({ type: "indexing", state: "progress", bytesRead: 9, totalBytes: 9, linesIndexed: 2 });
    expect(eventsOf(posted, "saved")).toEqual([{ type: "saved", totalLines: 2, totalBytes: 9, rev: 1, seen: 1 }]);
    expect([session.overlay.isDirty(), session.overlayEpoch, session.lineEpoch, session.gate.closed, file.opened]).toEqual([false, 1, 1, false, 2]);
  });

  it("keeps or patches the index when the save allows it", async () => {
    const inPlace = await edited(["a", "b"]);
    inPlace.writer.outcome = { inPlace: true };
    await inPlace.useCases.save.execute();
    expect(eventsOf(inPlace.posted, "saved")).toEqual([{ type: "saved", totalLines: 2, totalBytes: 4, rev: 0, seen: 1 }]);
    const patched = await edited(["a", "b"]);
    patched.writer.outcome = { shifts: [{ start: 0, end: 1, deltaBytes: 5, deltaLines: 0 }] };
    await patched.useCases.save.execute();
    expect(eventsOf(patched.posted, "saved")).toEqual([{ type: "saved", totalLines: 2, totalBytes: 9, rev: 0, seen: 1 }]);
    expect([patched.indexBuilder.builds, patched.session.lineEpoch]).toEqual([0, 0]);
  });

  it("has nothing to do without edits", async () => {
    const { posted, writer, useCases } = await wiredSession(["a"]);
    await useCases.save.execute();
    expect([posted, writer.saves]).toEqual([[], []]);
  });

  it("refuses to write over a file another program changed", async () => {
    const { file, posted, probe, useCases } = await edited(["a", "b"]);
    probe.same = false;
    await expect(useCases.save.execute()).rejects.toThrow("changed on disk");
    file.lines = ["a"];
    probe.same = true;
    await expect(useCases.save.execute()).rejects.toThrow("changed on disk");
    expect(eventsOf(posted, "saveError")).toEqual([
      { type: "saveError", message: changedOnDisk },
      { type: "saveError", message: changedOnDisk },
    ]);
  });

  it("takes in a last line completed on disk, unless it is the one edited", async () => {
    const { session, file, posted, useCases } = await wiredSession(["a", "unfini"]);
    session.index.install({ anchorLines: anchorsOf([0]), anchorOffsets: anchorsOf([0]), newlineCount: 1, size: 8, endsWithNewline: false });
    file.lines = ["a", "unfinished"];
    await useCases.editLine.execute({ line: 0, content: "A" }, 0);
    await useCases.save.execute();
    expect(file.lines).toEqual(["A", "unfinished"]);
    expect(eventsOf(posted, "saveStage")).toHaveLength(2);
    session.index.install({ anchorLines: anchorsOf([0]), anchorOffsets: anchorsOf([0]), newlineCount: 1, size: 8, endsWithNewline: false });
    file.lines = ["A", "unfinished line"];
    await useCases.editLine.execute({ line: 1, content: "changed" }, session.rev);
    await expect(useCases.save.execute()).rejects.toThrow("changed on disk");
  });

  it("says why a write failed and gives the file back", async () => {
    const { session, file, posted, writer, useCases } = await edited(["a"]);
    writer.commitFailure = Object.assign(new Error("EBUSY: locked"), { code: "EBUSY" });
    await expect(useCases.save.execute()).rejects.toThrow("EBUSY");
    expect(eventsOf(posted, "saveError")).toEqual([{ type: "saveError", message: "The file could not be replaced: operation not permitted (EBUSY)." }]);
    expect([session.overlay.isDirty(), session.gate.closed, file.opened]).toEqual([true, false, 2]);
  });

  it("empties the index when the saved file cannot be read back", async () => {
    const { session, posted, indexBuilder, useCases } = await edited(["a"]);
    indexBuilder.failure = new Error("EIO: i/o error");
    await useCases.save.execute();
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "The file was saved, but could not be read back (EIO: i/o error). Reopen it." }]);
    expect(eventsOf(posted, "indexing")).toEqual([{ type: "indexing", state: "stopped" }]);
    expect(session.index.totalLines).toBe(0);
  });

  it("saves as a copy, the document going back to its own file", async () => {
    const { session, file, posted, writer, useCases } = await edited(["a"]);
    await useCases.save.saveAs("/files/copy.log");
    expect([writer.copies.get("/files/copy.log"), file.lines, session.overlay.isDirty()]).toEqual([["EDITED"], ["a"], false]);
    expect(posted.map((event) => event.type).slice(-4)).toEqual(["saveStart", "saveProgress", "saveProgress", "saved"]);
    expect(eventsOf(posted, "saved")).toEqual([{ type: "saved", totalLines: 1, totalBytes: 2, rev: 1, seen: 1 }]);
    await useCases.editLine.execute({ line: 0, content: "again" }, 1);
    await useCases.save.saveAs(session.filePath);
    expect(file.lines).toEqual(["again"]);
  });

  it("tells the webview a Save As failed, the edits kept", async () => {
    const { session, posted, writer, useCases } = await edited(["a"]);
    writer.failure = new Error("ENOSPC: no space left on device");
    await expect(useCases.save.saveAs("/files/copy.log")).rejects.toThrow("ENOSPC");
    expect(eventsOf(posted, "saveError")).toHaveLength(1);
    expect(session.overlay.isDirty()).toBe(true);
  });
});

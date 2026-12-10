import { describe, expect, it } from "vitest";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

describe("KeepDocument", () => {
  it("backs the edits up with what the file looked like, and deletes the backup", async () => {
    const { session, stored, useCases } = await wiredSession(["a", "b"]);
    session.overlay.setLine(1, "B");
    const remove = await useCases.keep.backup("/backups/1");
    expect(JSON.parse(stored.get("/backups/1") ?? "")).toEqual({
      v: 2,
      size: 4,
      mtimeMs: 1000,
      digest: "a\nb",
      overlay: { patches: [[1, "B"]], insertions: [], deletions: [] },
    });
    await remove();
    expect(stored.size).toBe(0);
  });

  it("loads a backup to apply once open; one without identity never applies", async () => {
    const { session, context, stored, useCases } = await wiredSession(["a"]);
    await useCases.keep.backup("/backups/1");
    await useCases.keep.loadBackup("/backups/1");
    expect([context.history.saved.fromBackup, session.pendingRestore?.size]).toEqual([true, 2]);
    session.identity = undefined;
    await useCases.keep.backup("/backups/2");
    expect(JSON.parse(stored.get("/backups/2") ?? "")).toMatchObject({ size: -1, mtimeMs: -1, digest: "" });
    await useCases.keep.loadBackup("/backups/2");
    expect(session.pendingRestore).toBeUndefined();
    await useCases.keep.loadBackup("/backups/missing");
    expect(session.pendingRestore).toBeUndefined();
  });

  it("reverts to the file, reading it again only when it changed on disk", async () => {
    const { session, file, posted, indexBuilder, useCases } = await wiredSession(["a"]);
    session.overlay.setLine(0, "x");
    await useCases.keep.revert();
    expect([session.overlay.isDirty(), session.rev, indexBuilder.builds]).toEqual([false, 1, 0]);
    expect(eventsOf(posted, "editRangeApplied")).toEqual([{ type: "editRangeApplied", undone: true, totalLines: 1, rev: 1, seen: 0 }]);
    file.lines = ["a", "grown"];
    file.mtimeMs++;
    await useCases.keep.revert();
    expect([indexBuilder.builds, session.index.totalLines, session.rev]).toEqual([1, 2, 3]);
  });

  it("keeps what is shown when the file cannot be reached on revert", async () => {
    const { session, probe, indexBuilder, useCases } = await wiredSession(["a"]);
    probe.stat = async () => Promise.reject(new Error("ENOENT"));
    await useCases.keep.revert();
    expect([indexBuilder.builds, session.index.totalLines]).toEqual([0, 1]);
  });

  it("runs the editor's Save for the button, and reports when it fails", async () => {
    const { posted, answers, useCases } = await wiredSession(["a"]);
    await useCases.keep.requestSave();
    answers.saveFails = true;
    await useCases.keep.requestSave();
    expect(posted).toEqual([{ type: "error", message: "Save failed: no editor" }]);
  });
});

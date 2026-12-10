import { describe, expect, it } from "vitest";
import { eventsOf, last } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const backupOf = (overlay: object, size = 4, digest = "a\nb") => JSON.stringify({ v: 2, size, mtimeMs: 1, digest, overlay });

describe("OpenDocument", () => {
  it("indexes once the webview listens, then opens the file and says so", async () => {
    const { session, posted, file, useCases } = await wiredSession(["a", "b"], true);
    await useCases.open.execute(Promise.resolve());
    expect(posted.map((event) => event.type)).toEqual(["indexing", "indexing", "indexing", "ready"]);
    expect(eventsOf(posted, "ready")).toEqual([
      { type: "ready", totalLines: 2, totalBytes: 4, fileName: "sample.log", language: "plaintext", rev: 0, seen: 0 },
    ]);
    expect([file.opened, session.identity?.size]).toEqual([1, 4]);
  });

  it("indexes a document once, whatever the panels", async () => {
    const { indexBuilder, posted, useCases } = await wiredSession(["a"], true);
    await Promise.all([useCases.open.execute(Promise.resolve()), useCases.open.execute(Promise.resolve())]);
    expect([indexBuilder.builds, eventsOf(posted, "ready").length]).toEqual([1, 2]);
  });

  it("applies a hot exit backup to the very file it was made on", async () => {
    const { session, posted, stored, useCases } = await wiredSession(["a", "b"], true);
    stored.set("id", backupOf({ patches: [[0, "A"]], insertions: [[2, ["c"]]], deletions: [] }));
    await useCases.keep.loadBackup("id");
    await useCases.open.execute(Promise.resolve());
    expect([session.overlay.patchOf(0), session.virtualTotal()]).toEqual(["A", 3]);
    expect(eventsOf(posted, "ready")[0].totalLines).toBe(3);
    expect(eventsOf(posted, "dirty")).toEqual([{ type: "dirty", dirty: true }]);
  });

  it("drops a backup of another file", async () => {
    const { session, stored, useCases } = await wiredSession(["a", "b"], true);
    stored.set("id", backupOf({ patches: [[0, "A"]], insertions: [], deletions: [] }, 4, "other"));
    await useCases.keep.loadBackup("id");
    await useCases.open.execute(Promise.resolve());
    expect(session.overlay.isDirty()).toBe(false);
  });

  it("reports a file that cannot be opened", async () => {
    const { posted, indexBuilder, useCases } = await wiredSession(["a"], true);
    indexBuilder.failure = new Error("EACCES: permission denied\n    at open");
    await useCases.open.execute(Promise.resolve());
    expect(last(posted)).toEqual({ type: "error", message: "Open failed: EACCES: permission denied" });
  });

  it("lets go of the file when the document closes while it opens", async () => {
    const { session, file, posted, useCases } = await wiredSession(["a"], true);
    file.onOpen = () => session.dispose();
    await useCases.open.execute(Promise.resolve());
    expect([session.reader, file.opened, file.closed, eventsOf(posted, "ready")]).toEqual([undefined, 1, 1, []]);
  });

  it("sweeps leftovers of an interrupted save again later, until closed", async () => {
    const { session, answers, useCases } = await wiredSession(["a"], true);
    let sweeps = 0;
    answers.sweepAgain = 5;
    const sweeper = { sweep: async () => (sweeps++, answers.sweepAgain) };
    Object.assign(useCases.open, { sweeper });
    await useCases.open.execute(Promise.resolve());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sweeps).toBe(2);
    session.dispose();
    await useCases.open.execute(Promise.resolve());
  });
});

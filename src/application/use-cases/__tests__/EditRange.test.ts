import { describe, expect, it } from "vitest";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const at = (fromLine: number, fromCol: number, toLine: number, toCol: number) => ({ fromLine, fromCol, toLine, toCol });

describe("EditRange", () => {
  it("splits a line; undo and redo restore the touched lines", async () => {
    const { session, posted, editor, useCases } = await wiredSession(["hello", "world"]);
    await useCases.editRange.execute({ range: at(0, 5, 0, 5), replacement: "\n" }, 0, 4);
    const applied = { type: "editRangeApplied", requestId: 4, undone: false, totalLines: 3, caretLine: 1, caretCol: 0, fromLine: 0, rev: 0, seen: 1 };
    expect(posted).toEqual([applied, { type: "dirty", dirty: true }]);
    expect(editor.entries.map((entry) => entry.label)).toEqual(["Edit range"]);
    await editor.entries[0].undo();
    expect(session.overlay.isDirty()).toBe(false);
    await editor.entries[0].redo();
    expect(session.overlay.insertedLine(1, 0)).toBe("");
    expect(eventsOf(posted, "editRangeApplied").slice(1)).toEqual([
      { type: "editRangeApplied", undone: true, totalLines: 2, caretLine: 0, caretCol: 5, rev: 1, seen: 1 },
      { type: "editRangeApplied", undone: false, resync: true, totalLines: 3, caretLine: 1, caretCol: 0, rev: 2, seen: 1 },
    ]);
  });

  it("answers a one line edit as a range, applied as a line edit", async () => {
    const { session, posted, editor, useCases } = await wiredSession(["hello"]);
    await useCases.editRange.execute({ range: at(0, 1, 0, 3), replacement: "X", expectFrom: "hello" }, 0, 7);
    expect(session.overlay.patchOf(0)).toBe("hXlo");
    expect(eventsOf(posted, "editRangeApplied")).toEqual([
      { type: "editRangeApplied", requestId: 7, undone: false, totalLines: 1, caretLine: 0, caretCol: 2, fromLine: 0, rev: 0, seen: 1 },
    ]);
    expect(editor.entries.map((entry) => entry.label)).toEqual(["Edit line 1"]);
  });

  it("refuses a range past the end or made on other text, with one answer each", async () => {
    const { session, posted, useCases } = await wiredSession(["a", "b"]);
    await useCases.editRange.execute({ range: at(1, 0, 2, 0), replacement: "" }, 0, 1);
    await useCases.editRange.execute({ range: at(0, 0, 0, 1), replacement: "x", expectFrom: "other" }, 1, 2);
    await useCases.editRange.execute({ range: at(0, 0, 1, 0), replacement: "", expectFrom: "a", expectTo: "other" }, 2, 3);
    expect(session.overlay.isDirty()).toBe(false);
    expect(eventsOf(posted, "error")).toEqual([]);
    expect(eventsOf(posted, "editRangeApplied").map((event) => [event.requestId, event.undone, event.rev])).toEqual([
      [1, true, 1],
      [2, true, 2],
      [3, true, 3],
    ]);
  });

  it("reports a range that cannot apply and keeps the edits as they were", async () => {
    const { session, posted, useCases } = await wiredSession(["a", "b"]);
    session.overlay.setLine(0, "kept");
    await useCases.editRange.execute({ range: at(1, 0, 0, 0), replacement: "x\ny" }, 0, 1);
    expect(session.overlay.snapshot()).toEqual({ patches: [[0, "kept"]], insertions: [], deletions: [] });
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "Edit failed: invalid range" }]);
  });

  it("replaces a line shown truncated only as a whole", async () => {
    const { session, file, posted, useCases } = await wiredSession(["a very long line", "b"]);
    file.maxLine = 4;
    await useCases.editRange.execute({ range: at(0, 2, 0, 3), replacement: "x" }, 0, 1);
    expect(eventsOf(posted, "error")).toHaveLength(1);
    await useCases.editRange.execute({ range: at(0, 0, 1, 0), replacement: "" }, 1, 2);
    expect([session.overlay.patchOf(0), session.overlay.isDeleted(1)]).toEqual(["b", true]);
  });

  it("no longer undoes a range edit once saved", async () => {
    const { posted, editor, useCases } = await wiredSession(["a"]);
    await useCases.editRange.execute({ range: at(0, 1, 0, 1), replacement: "\nb" }, 0, 1);
    await useCases.save.execute();
    await editor.entries[0].undo();
    await editor.entries[0].redo();
    expect(eventsOf(posted, "error").map((event) => event.message)).toEqual([
      "This change can no longer be undone or redone: the file was saved or reloaded since.",
      "This change can no longer be undone or redone: the file was saved or reloaded since.",
    ]);
  });

  it("refuses a malformed range edit", async () => {
    const { posted, useCases } = await wiredSession(["a"]);
    await useCases.editRange.execute(null, 0, 3);
    expect(eventsOf(posted, "editRangeApplied")).toEqual([{ type: "editRangeApplied", requestId: 3, undone: true, totalLines: 1, rev: 1, seen: 1 }]);
  });
});

import { describe, expect, it } from "vitest";
import { eventsOf, openSession, RecordedHistory } from "../../__tests__/fakes";
import { EditLine } from "../EditLine";
import { EditRange } from "../EditRange";

describe("EditLine", () => {
  it("rewrites an original line; undo puts back the text shown before", async () => {
    const { session, posted, context } = await openSession(["a", "b"]);
    const history = new RecordedHistory();
    const edit = new EditLine(context, history);
    await edit.execute(1, "first");
    await edit.execute(1, "second");
    expect(history.entries.map((entry) => entry.label)).toEqual(["Edit line 2", "Edit line 2"]);
    history.entries[1].undo();
    expect(session.overlay.patchOf(1)).toBe("first");
    history.entries[1].redo();
    expect(session.overlay.patchOf(1)).toBe("second");
    expect(eventsOf(posted, "dirty")).toEqual([
      { type: "dirty", dirty: true },
      { type: "dirty", dirty: true },
    ]);
    expect(eventsOf(posted, "invalidate")).toEqual([
      { type: "invalidate", line: 1 },
      { type: "invalidate", line: 1 },
    ]);
  });

  it("undoes into a deletion when the line could not be read", async () => {
    const { session, context } = await openSession(["a"]);
    await session.closeReader();
    const history = new RecordedHistory();
    await new EditLine(context, history).execute(0, "x");
    history.entries[0].undo();
    expect(session.overlay.isDeleted(0)).toBe(true);
  });

  it("edits an inserted line where it stands", async () => {
    const { session, context } = await openSession(["a", "b"]);
    session.overlay.insertAt(1, 0, ["new"]);
    const history = new RecordedHistory();
    await new EditLine(context, history).execute(1, "NEW");
    expect(session.overlay.insertedBefore(1)).toEqual(["NEW"]);
    history.entries[0].undo();
    expect(session.overlay.insertedBefore(1)).toEqual(["new"]);
    history.entries[0].redo();
    expect(session.overlay.insertedBefore(1)).toEqual(["NEW"]);
  });

  it("ignores a line past the end", async () => {
    const { posted, context } = await openSession(["a"]);
    await new EditLine(context, new RecordedHistory()).execute(5, "x");
    expect(posted).toEqual([]);
  });
});

describe("EditRange", () => {
  it("applies the replacement and records a snapshot undo", async () => {
    const { session, posted, context } = await openSession(["hello", "world"]);
    const history = new RecordedHistory();
    await new EditRange(context, history).execute({ fromLine: 0, fromCol: 5, toLine: 0, toCol: 5 }, "\n", 4);
    const applied = { type: "editRangeApplied", requestId: 4, undone: false, totalLines: 3, caretLine: 1, caretCol: 0 };
    expect(eventsOf(posted, "editRangeApplied")).toEqual([{ ...applied, fromLine: 0 }]);
    expect(eventsOf(posted, "dirty")).toEqual([{ type: "dirty", dirty: true }]);
    expect(history.entries[0].label).toBe("Edit range");
    history.entries[0].undo();
    expect(session.overlay.isDirty()).toBe(false);
    history.entries[0].redo();
    expect(session.overlay.insertedBefore(1)).toEqual([""]);
    expect(eventsOf(posted, "editRangeApplied").slice(1)).toEqual([
      { type: "editRangeApplied", requestId: 4, undone: true, totalLines: 2 },
      applied,
    ]);
  });

  it("keeps the edits as they were when the range cannot apply", async () => {
    const { session, posted, context } = await openSession(["a"]);
    session.overlay.setLine(0, "kept");
    await new EditRange(context, new RecordedHistory()).execute({ fromLine: 4, fromCol: 0, toLine: 4, toCol: 0 }, "x", 1);
    expect(session.overlay.snapshot()).toEqual({ patches: [[0, "kept"]], insertions: [], deletions: [] });
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "Edit failed: virtual line 4 out of range" }]);
  });
});

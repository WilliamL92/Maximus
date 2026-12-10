import { describe, expect, it } from "vitest";
import { eventsOf, last } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";
import { UndoRecorder } from "../UndoRecorder";

const tooLong = "This line is too long to be edited here (it is displayed truncated). It was left unchanged.";
const stale = "This change can no longer be undone or redone: the file was saved or reloaded since.";

describe("EditLine", () => {
  it("rewrites an original line; undo and redo swap it, back to the file's text", async () => {
    const { session, posted, editor, useCases } = await wiredSession(["a", "b"]);
    await useCases.editLine.execute({ line: 1, content: "first", prev: "b" }, 0);
    await useCases.editLine.execute({ line: 1, content: "second", prev: "first" }, 0);
    expect(editor.entries.map((entry) => entry.label)).toEqual(["Edit line 2", "Edit line 2"]);
    await editor.entries[1].undo();
    expect(session.overlay.patchOf(1)).toBe("first");
    await editor.entries[1].redo();
    expect(session.overlay.patchOf(1)).toBe("second");
    await editor.entries[1].undo();
    await editor.entries[0].undo();
    expect(session.overlay.isDirty()).toBe(false);
    expect(eventsOf(posted, "invalidate")).toEqual([1, 2, 3, 4].map((rev) => ({ type: "invalidate", line: 1, rev, seen: 2 })));
    expect(last(eventsOf(posted, "dirty"))).toEqual({ type: "dirty", dirty: false });
  });

  it("makes the view reload for an edit of another revision", async () => {
    const { session, posted, useCases } = await wiredSession(["a"]);
    await useCases.editLine.execute({ line: 0, content: "x" }, 5);
    expect(session.overlay.isDirty()).toBe(false);
    expect(posted).toEqual([
      { type: "editRangeApplied", undone: true, totalLines: 1, rev: 0, seen: 1 },
      { type: "dirty", dirty: false },
    ]);
  });

  it("refuses a malformed edit, one made on other text and one past the end", async () => {
    const { session, posted, useCases } = await wiredSession(["a"]);
    await useCases.editLine.execute(null, 0);
    await useCases.editLine.execute({ line: 0, content: "x", prev: "zzz" }, 1);
    await useCases.editLine.execute({ line: 5, content: "x" }, 2);
    expect(session.overlay.isDirty()).toBe(false);
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "This edit could not be applied (invalid or too large)." }]);
    expect(eventsOf(posted, "editRangeApplied").map((event) => [event.rev, event.seen])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it("refuses to edit a line shown truncated", async () => {
    const { session, file, posted, useCases } = await wiredSession(["a very long line"]);
    file.maxLine = 4;
    await useCases.editLine.execute({ line: 0, content: "x" }, 0);
    expect(session.overlay.isDirty()).toBe(false);
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: tooLong }]);
  });

  it("edits an inserted line where it stands, until a save makes it a file line", async () => {
    const { session, posted, editor, useCases } = await wiredSession(["a", "b"]);
    session.overlay.insertions.set(1, ["new"]);
    session.overlay.changed();
    await useCases.editLine.execute({ line: 1, content: "NEW", prev: "new" }, 0);
    await editor.entries[0].undo();
    expect(session.overlay.insertedLine(1, 0)).toBe("new");
    await editor.entries[0].redo();
    expect(session.overlay.insertedLine(1, 0)).toBe("NEW");
    await useCases.save.execute();
    await editor.entries[0].undo();
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: stale }]);
  });

  it("undoes an original line after a save that moved no line", async () => {
    const { session, file, posted, editor, writer, useCases } = await wiredSession(["a", "b"]);
    writer.outcome = { inPlace: true };
    await useCases.editLine.execute({ line: 0, content: "A" }, 0);
    await useCases.save.execute();
    expect(file.lines).toEqual(["A", "b"]);
    await editor.entries[0].undo();
    expect(session.overlay.patchOf(0)).toBe("a");
    expect(last(eventsOf(posted, "invalidate"))).toMatchObject({ line: 0 });
  });

  it("drops every step when one fails, and tells the webview", async () => {
    const { session, posted, editor, context, useCases } = await wiredSession(["a"]);
    const failing = async (): Promise<false> => {
      throw new Error("disk gone");
    };
    new UndoRecorder(context, useCases.replies).record("Broken", failing, failing);
    await editor.entries[0].undo();
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "Undo failed: disk gone" }]);
    expect(session.rev).toBe(1);
    session.dispose();
    await editor.entries[0].redo();
    expect(eventsOf(posted, "error")).toHaveLength(1);
  });
});

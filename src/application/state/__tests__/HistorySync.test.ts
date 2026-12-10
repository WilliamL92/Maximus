import { describe, expect, it } from "vitest";
import { openSession } from "../../__tests__/fakes";
import { HistoryStep } from "../UndoLog";

function step(done: string[], name: string): HistoryStep {
  return { undo: async () => void done.push(`undo ${name}`), redo: async () => void done.push(`redo ${name}`) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

describe("HistorySync", () => {
  it("hands VS Code one entry per edit, undone and redone in the queue", async () => {
    const { context, editor } = await openSession(["a"]);
    const done: string[] = [];
    context.history.record(step(done, "a"), "Edit line 1");
    expect(editor.entries.map((entry) => entry.label)).toEqual(["Edit line 1"]);
    await editor.entries[0].undo();
    await editor.entries[0].redo();
    expect(done).toEqual(["undo a", "redo a"]);
  });

  it("confirms the edits with one round trip shortly after the last", async () => {
    const { context, editor } = await openSession(["a"]);
    context.history.record(step([], "a"), "one");
    context.history.record(step([], "b"), "two");
    await settle();
    expect(editor.roundTrips).toBe(1);
  });

  it("tells VS Code of edits it would not show, and of nothing once disposed", async () => {
    const { session, context, editor } = await openSession(["a"]);
    session.overlay.setLine(0, "x");
    context.history.flagModified();
    context.history.flagModified();
    expect(editor.changes).toBe(1);
    context.history.dispose();
    context.history.saved.saveResolved();
    context.history.flagModified();
    expect(editor.changes).toBe(1);
  });

  it("saves in the queue, then settles the saved place after VS Code's answer", async () => {
    const { session, context, editor } = await openSession(["a"]);
    const order: string[] = [];
    await context.history.queueSave(async () => void order.push("write"));
    await session.queue.run(async () => void order.push("after"));
    expect(order).toEqual(["write", "after"]);
    expect(editor.roundTrips).toBe(1);
    await expect(context.history.queueSave(async () => Promise.reject(new Error("disk full")))).rejects.toThrow("disk full");
    await session.queue.run(async () => undefined);
    expect(editor.roundTrips).toBe(1);
  });

  it("forgets the steps and goes back to the saved ones", async () => {
    const { context, editor } = await openSession(["a"]);
    const done: string[] = [];
    context.history.record(step(done, "a"), "one");
    context.history.forget();
    await editor.entries[0].undo();
    context.history.record(step(done, "b"), "two");
    await context.history.queueSave(async () => undefined);
    context.history.record(step(done, "c"), "three");
    context.history.reverted();
    await editor.entries[2].undo();
    expect(done).toEqual(["undo b"]);
  });
});

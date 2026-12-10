import { describe, expect, it } from "vitest";
import { HistoryStep, UndoLog } from "../UndoLog";

function stepsOf(done: string[]): (name: string) => HistoryStep {
  return (name) => ({
    undo: async () => void done.push(`undo ${name}`),
    redo: async () => void done.push(`redo ${name}`),
  });
}

describe("UndoLog", () => {
  it("undoes the last edit applied and redoes the last undone", async () => {
    const done: string[] = [];
    const step = stepsOf(done);
    const log = new UndoLog();
    log.push(step("a"));
    log.push(step("b"));
    await log.travel(false);
    await log.travel(false);
    await log.travel(false);
    await log.travel(true);
    log.push(step("c"));
    await log.travel(true);
    expect(done).toEqual(["undo b", "undo a", "redo a"]);
  });

  it("goes back to the steps of the last save on revert", async () => {
    const done: string[] = [];
    const step = stepsOf(done);
    const log = new UndoLog();
    log.push(step("saved"));
    log.saved();
    log.push(step("after"));
    log.reverted();
    await log.travel(true);
    await log.travel(false);
    expect(done).toEqual(["undo saved"]);
  });

  it("forgets every step", async () => {
    const done: string[] = [];
    const log = new UndoLog();
    log.push(stepsOf(done)("a"));
    log.saved();
    log.forget();
    log.reverted();
    await log.travel(false);
    expect(done).toEqual([]);
  });
});

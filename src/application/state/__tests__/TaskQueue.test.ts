import { describe, expect, it } from "vitest";
import { FileGate } from "../FileGate";
import { TaskQueue } from "../TaskQueue";

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((settle) => (resolve = settle));
  return { promise, resolve };
}

describe("TaskQueue", () => {
  it("runs one task at a time in the order asked, past a failure", async () => {
    const queue = new TaskQueue();
    const order: string[] = [];
    const hold = deferred();
    const first = queue.run(async () => {
      await hold.promise;
      order.push("first");
    });
    const failing = queue.run(async () => {
      order.push("failing");
      throw new Error("broken");
    });
    const third = queue.run(async () => {
      order.push("third");
      return 3;
    });
    hold.resolve();
    await first;
    await expect(failing).rejects.toThrow("broken");
    expect(await third).toBe(3);
    expect(order).toEqual(["first", "failing", "third"]);
  });

  it("tells when every queued edit is applied, a failed one too", async () => {
    const queue = new TaskQueue();
    const hold = deferred();
    let applied = false;
    const edit = queue.runEdit(async () => {
      await hold.promise;
      throw new Error("refused");
    });
    const waiting = queue.editsApplied.then(() => (applied = true));
    await Promise.resolve();
    expect(applied).toBe(false);
    hold.resolve();
    await expect(edit).rejects.toThrow("refused");
    await waiting;
    expect(applied).toBe(true);
  });
});

describe("FileGate", () => {
  it("holds readers while closed and lets them go when it opens", async () => {
    const gate = new FileGate();
    await gate.passed();
    gate.close();
    gate.close();
    let passed = false;
    const waiting = gate.passed().then(() => (passed = true));
    await Promise.resolve();
    expect([gate.closed, passed]).toEqual([true, false]);
    gate.open();
    gate.open();
    await waiting;
    expect([gate.closed, passed]).toEqual([false, true]);
  });

  it("keeps a reader waiting when it closes again before the reader runs", async () => {
    const gate = new FileGate();
    gate.close();
    let passed = false;
    const waiting = gate.passed().then(() => (passed = true));
    gate.open();
    gate.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(passed).toBe(false);
    gate.open();
    await waiting;
    expect(passed).toBe(true);
  });
});

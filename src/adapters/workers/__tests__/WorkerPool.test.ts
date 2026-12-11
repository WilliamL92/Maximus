import { afterEach, describe, expect, it, vi } from "vitest";
import { AbortFlag } from "../../../domain/cancel/AbortFlag";
import { WorkerControl } from "../PoolRun";
import { WorkerReply } from "../worker-jobs";
import { fakePool, jobs, settle } from "./fake-thread";

function resolveOnDone(message: WorkerReply, _index: number, control: WorkerControl): void {
  if (message.type === "done") control.resolve();
}

afterEach(() => {
  vi.useRealTimers();
});

describe("WorkerPool", () => {
  it("runs the next run on the threads the last one used", async () => {
    const { pool, threads } = fakePool();
    const first = pool.run(jobs(2), resolveOnDone);
    threads.forEach((thread) => thread.reply("done"));
    await first;
    expect(threads.every((thread) => !thread.held)).toBe(true);
    const second = pool.run(jobs(2), resolveOnDone);
    threads.forEach((thread) => thread.reply("done"));
    await second;
    expect(threads).toHaveLength(2);
    expect(threads.map((thread) => thread.tasks.length)).toEqual([2, 2]);
  });

  it("gives a new run the threads a stopped run is about to give back", async () => {
    const { pool, threads } = fakePool();
    const abort = new AbortFlag();
    const stopped = pool.run(jobs(1), resolveOnDone, abort);
    abort.abort();
    const next = pool.run(jobs(1), resolveOnDone);
    expect(threads).toHaveLength(1);
    threads[0].reply("stopped");
    await expect(stopped).rejects.toMatchObject({ name: "AbortError" });
    expect(threads[0].tasks).toHaveLength(2);
    expect(threads[0].stopRaised()).toBe(false);
    threads[0].reply("done");
    await next;
  });

  it("ends a thread left idle, and starts a fresh one afterwards", async () => {
    vi.useFakeTimers();
    const { pool, threads } = fakePool({ idleMs: 1000, graceMs: 50 });
    const first = pool.run(jobs(1), resolveOnDone);
    threads[0].reply("done");
    await first;
    vi.advanceTimersByTime(999);
    expect(threads[0].terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(threads[0].terminated).toBe(true);
    const second = pool.run(jobs(1), resolveOnDone);
    expect(threads).toHaveLength(2);
    threads[1].reply("done");
    await second;
  });

  it("ends a thread whose job ignores the stop, and never lends it again", async () => {
    vi.useFakeTimers();
    const { pool, threads } = fakePool({ idleMs: 1000, graceMs: 50 });
    const abort = new AbortFlag();
    const stuck = pool.run(jobs(1), resolveOnDone, abort);
    abort.abort();
    const next = pool.run(jobs(1), resolveOnDone);
    vi.advanceTimersByTime(50);
    expect(threads[0].terminated).toBe(true);
    await expect(stuck).rejects.toMatchObject({ name: "AbortError" });
    // The waiting run counted on that thread: it gets a new one.
    expect(threads).toHaveLength(2);
    expect(threads[1].tasks).toHaveLength(1);
    threads[1].reply("done");
    await next;
  });

  it("ends every thread on dispose", async () => {
    const { pool, threads } = fakePool();
    const run = pool.run(jobs(2), resolveOnDone);
    threads[0].reply("done");
    await settle();
    pool.dispose();
    await expect(run).rejects.toThrow(/exited unexpectedly/);
    expect(threads.every((thread) => thread.terminated)).toBe(true);
  });
});

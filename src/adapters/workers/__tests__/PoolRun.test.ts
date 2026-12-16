import { describe, expect, it } from "vitest";
import { AbortFlag } from "../../../domain/cancel/AbortFlag";
import { WorkerControl } from "../PoolRun";
import { WorkerReply } from "../worker-jobs";
import { fakePool, jobs, settle } from "./fake-thread";

describe("PoolRun", () => {
  it("ends a run stopped by one job only once every job has noticed", async () => {
    const { pool, threads } = fakePool();
    const heard: string[] = [];
    let finished = false;
    const run = pool
      .run(jobs(2), (message: WorkerReply, index: number, control: WorkerControl) => {
        heard.push(`${index}:${message.type}`);
        if (index === 0 && message.type === "progress") control.stopAll();
      })
      .then(() => (finished = true));
    threads[0].reply("progress");
    expect(threads[1].stopRaised()).toBe(true);
    threads[1].reply("progress");
    threads[0].reply("stopped");
    await settle();
    expect(finished).toBe(false);
    threads[1].reply("stopped");
    await run;
    expect(heard).toEqual(["0:progress"]);
  });

  it("fails with the job's own error, and keeps the thread", async () => {
    const { pool, threads } = fakePool();
    const failing = pool.run(jobs(1), (message: WorkerReply, _index: number, control: WorkerControl) => {
      if (message.type === "error") control.reject(new Error(message.message));
    });
    threads[0].emit("message", { type: "error", message: "EACCES: permission denied" });
    await expect(failing).rejects.toThrow("EACCES");
    const next = pool.run(jobs(1), (message: WorkerReply, _index: number, control: WorkerControl) => {
      if (message.type === "done") control.resolve();
    });
    threads[0].reply("done");
    await next;
    expect(threads).toHaveLength(1);
  });

  it("fails when a thread dies under its job, and stops the others", async () => {
    const { pool, threads } = fakePool();
    const run = pool.run(jobs(2), () => undefined);
    threads[0].emit("error", new Error("out of memory"));
    threads[0].emit("exit", 1);
    await settle();
    expect(threads[1].stopRaised()).toBe(true);
    threads[1].reply("stopped");
    await expect(run).rejects.toThrow("out of memory");
  });

  it("fails, and keeps the thread, when a message cannot be handled", async () => {
    const { pool, threads } = fakePool();
    const failing = pool.run(jobs(1), () => {
      throw new Error("handler broke");
    });
    threads[0].reply("done");
    await expect(failing).rejects.toThrow("handler broke");
    const next = pool.run(jobs(1), (message: WorkerReply, _index: number, control: WorkerControl) => {
      if (message.type === "done") control.resolve();
    });
    threads[0].reply("done");
    await next;
    expect(threads).toHaveLength(1);
  });

  it("starts no job when the run is aborted before it begins", async () => {
    const { pool, threads } = fakePool();
    const abort = new AbortFlag();
    abort.abort();
    await expect(pool.run(jobs(3), () => undefined, abort)).rejects.toMatchObject({ name: "AbortError" });
    expect(threads).toHaveLength(0);
  });
});

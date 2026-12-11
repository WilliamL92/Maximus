import { EventEmitter } from "node:events";
import { ThreadLike } from "../PooledThread";
import { PoolJob, PoolTask } from "../worker-jobs";
import { WorkerPool } from "../WorkerPool";

/** A thread that runs nothing: the test reads the tasks it was given and
 *  answers for the job. */
export class FakeThread extends EventEmitter implements ThreadLike {
  readonly tasks: PoolTask[] = [];
  terminated = false;
  held = true;

  postMessage(value: unknown): void {
    this.tasks.push(value as PoolTask);
  }

  terminate(): Promise<number> {
    this.terminated = true;
    queueMicrotask(() => this.emit("exit", 1));
    return Promise.resolve(1);
  }

  ref(): void {
    this.held = true;
  }

  unref(): void {
    this.held = false;
  }

  reply(type: "done" | "stopped" | "hits" | "progress"): void {
    this.emit("message", { type });
  }

  /** The stop cell of the task it runs now. */
  stopRaised(): boolean {
    const task = this.tasks[this.tasks.length - 1];
    return task !== undefined && Atomics.load(task.stop, 0) !== 0;
  }
}

/** A pool over fake threads; `threads` lists every one it started. */
export function fakePool(timing = { idleMs: 1000, graceMs: 50 }): { pool: WorkerPool; threads: FakeThread[] } {
  const threads: FakeThread[] = [];
  const pool = new WorkerPool(() => {
    const thread = new FakeThread();
    threads.push(thread);
    return thread;
  }, timing);
  return { pool, threads };
}

export function jobs(count: number): PoolJob[] {
  return Array.from({ length: count }, (_, workerId) => ({ kind: "index", filePath: "f", startByte: 0, endByte: 1, workerId, step: 1 }));
}

/** Lets promise callbacks and queued microtasks run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

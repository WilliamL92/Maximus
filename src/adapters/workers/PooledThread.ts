import { PoolTask, WorkerReply } from "./worker-jobs";

/** What the pool needs of a thread: a `Worker` has all of it. */
export interface ThreadLike {
  postMessage(value: unknown): void;
  on(event: "message", listener: (value: unknown) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "exit", listener: (exitCode: number) => void): unknown;
  terminate(): Promise<number>;
  ref(): void;
  unref(): void;
}

/** What a run hears from the thread that runs one of its jobs. */
export interface ThreadTask {
  onMessage(message: WorkerReply): void;
  onError(error: Error): void;
  /** The job is over: its last message came (null) or its thread is gone. */
  onEnd(exitCode: number | null): void;
}

interface ThreadOwner {
  free(thread: PooledThread): void;
  forget(thread: PooledThread): void;
}

const lastTypes: ReadonlySet<string> = new Set(["done", "error", "stopped"]);

/** One thread of the pool, one job at a time. It holds the process open
 *  only while it works; a timer ends it when a job ignores a stop request,
 *  or when it has been idle too long. */
export class PooledThread {
  /** Its run stopped: the thread comes back as soon as the job notices. */
  draining = false;
  private ending = false;
  private task?: ThreadTask;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly thread: ThreadLike,
    private readonly owner: ThreadOwner,
  ) {
    thread.on("message", (message) => this.receive(message as WorkerReply));
    thread.on("error", (error) => this.task?.onError(error));
    thread.on("exit", (exitCode) => this.exit(exitCode));
  }

  start(task: PoolTask, listener: ThreadTask): void {
    this.clearTimer();
    this.task = listener;
    this.thread.ref();
    this.thread.postMessage(task);
  }

  drain(graceMs: number): void {
    if (!this.task || this.draining) return;
    this.draining = true;
    this.after(graceMs, () => this.end());
  }

  rest(idleMs: number): void {
    this.thread.unref();
    this.after(idleMs, () => {
      // Out of the pool first: no run may lease a thread on its way out.
      this.owner.forget(this);
      this.end();
    });
  }

  end(): void {
    this.ending = true;
    this.clearTimer();
    this.thread.terminate().catch(() => undefined);
  }

  private receive(message: WorkerReply): void {
    const task = this.task;
    if (!task) return;
    task.onMessage(message);
    if (!lastTypes.has(message.type)) return;
    this.finish(task, null);
    if (!this.ending) this.owner.free(this);
  }

  private exit(exitCode: number): void {
    const task = this.task;
    if (task) this.finish(task, exitCode);
    this.clearTimer();
    this.owner.forget(this);
  }

  private finish(task: ThreadTask, exitCode: number | null): void {
    this.task = undefined;
    this.draining = false;
    this.clearTimer();
    task.onEnd(exitCode);
  }

  private after(ms: number, action: () => void): void {
    this.clearTimer();
    this.timer = setTimeout(action, ms);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

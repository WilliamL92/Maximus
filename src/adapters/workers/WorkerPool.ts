import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { AbortFlag } from "../../domain/cancel/AbortFlag";
import { PooledThread, ThreadLike } from "./PooledThread";
import { PoolRun, RunHandler, ThreadSource } from "./PoolRun";
import { PoolJob, WorkerReply } from "./worker-jobs";

export interface PoolTiming {
  /** How long a thread with nothing to do is kept. */
  idleMs: number;
  /** How long a stopped job has to notice before its thread is ended. */
  graceMs: number;
}

const defaultTiming: PoolTiming = { idleMs: 20_000, graceMs: 250 };

/** A thread waiting for work keeps its young generation whole: 4 MB holds
 *  a job's garbage and was as fast as V8's default, which grew to 16 MB. */
const threadLimits = { maxYoungGenerationSizeMb: 4 };

function spawnWorker(): ThreadLike {
  return new Worker(join(__dirname, "pool-worker.js"), { resourceLimits: threadLimits });
}

/** The worker threads of every editor, kept between runs: starting one
 *  costs more than a search of a few hundred megabytes, and Ctrl+D or a
 *  query typed letter by letter starts runs back to back. A run takes an
 *  idle thread, else one that a stopped run is about to give back, else a
 *  new one; a thread idle for `idleMs` ends, so memory goes back once the
 *  user is done. */
export class WorkerPool implements ThreadSource {
  private readonly idle: PooledThread[] = [];
  private readonly busy = new Set<PooledThread>();
  private readonly waiting: Array<(thread: PooledThread) => void> = [];
  private disposed = false;

  constructor(
    private readonly spawn: () => ThreadLike = spawnWorker,
    private readonly timing: PoolTiming = defaultTiming,
  ) {}

  /** Runs one job per thread; see `PoolRun` for how it ends. */
  run<Message extends WorkerReply>(jobs: readonly PoolJob[], onMessage: RunHandler<Message>, abort?: AbortFlag): Promise<void> {
    return new PoolRun<Message>(this, this.timing.graceMs, abort).execute(jobs, onMessage);
  }

  lease(take: (thread: PooledThread) => void): void {
    const thread = this.idle.pop() ?? (this.draining() > this.waiting.length ? undefined : this.newThread());
    if (!thread) {
      this.waiting.push(take);
      return;
    }
    this.busy.add(thread);
    take(thread);
  }

  free(thread: PooledThread): void {
    const take = this.waiting.shift();
    if (take) return take(thread);
    this.busy.delete(thread);
    if (this.disposed) return thread.end();
    this.idle.push(thread);
    thread.rest(this.timing.idleMs);
  }

  forget(thread: PooledThread): void {
    this.busy.delete(thread);
    const at = this.idle.indexOf(thread);
    if (at >= 0) this.idle.splice(at, 1);
    // Waiters counted on draining threads that will not come back.
    while (this.waiting.length > this.draining()) {
      const take = this.waiting.shift();
      const fresh = this.newThread();
      this.busy.add(fresh);
      take?.(fresh);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const thread of [...this.idle, ...this.busy]) thread.end();
    this.idle.length = 0;
  }

  private draining(): number {
    let count = 0;
    for (const thread of this.busy) if (thread.draining) count++;
    return count;
  }

  private newThread(): PooledThread {
    return new PooledThread(this.spawn(), this);
  }
}

import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";
import { PooledThread } from "./PooledThread";
import { newStopCell, raiseStop } from "./stop-signal";
import { PoolJob, WorkerReply } from "./worker-jobs";

export interface WorkerControl {
  resolve(): void;
  reject(error: unknown): void;
  /** Stops every job of the run and counts the run as finished. */
  stopAll(): void;
}

export type RunHandler<Message> = (message: Message, index: number, control: WorkerControl) => void;

export interface ThreadSource {
  /** Calls `take` with a thread, at once or as soon as one is free. */
  lease(take: (thread: PooledThread) => void): void;
  free(thread: PooledThread): void;
}

interface JobEnd {
  settle(exitCode: number | null): void;
  ended(): void;
}

/** One run of jobs, each on a thread of the pool, all sharing one stop
 *  cell. It ends once every job has sent its last message or lost its
 *  thread: their files are closed then, and Windows refuses to rename a
 *  file still open. An abort, `stopAll` or a failure raises the stop cell;
 *  a job that has not noticed within the grace period (a regex lost in
 *  backtracking) has its thread ended. */
export class PoolRun<Message extends WorkerReply> {
  private readonly stop = newStopCell();
  private halted = false;
  private stoppedAll = false;
  private readonly running = new Set<PooledThread>();
  private readonly waiting = new Set<JobEnd>();

  constructor(
    private readonly pool: ThreadSource,
    private readonly graceMs: number,
    private readonly abort?: AbortFlag,
  ) {}

  async execute(jobs: readonly PoolJob[], onMessage: RunHandler<Message>): Promise<void> {
    const unsubscribe = this.abort?.onAbort(() => this.halt());
    const ends: Promise<void>[] = [];
    const runs = jobs.map(
      (job, index) =>
        new Promise<void>((resolve, reject) => {
          const control: WorkerControl = { resolve, reject, stopAll: () => this.stopAll(resolve) };
          const settle = (exitCode: number | null): void => {
            if (this.stoppedAll) resolve();
            else if (this.abort?.aborted) reject(new AbortError());
            else reject(new Error(exitCode === null ? `Worker #${index} stopped` : `Worker #${index} exited unexpectedly (code ${exitCode})`));
          };
          const deliver = (message: Message): void => onMessage(message, index, control);
          ends.push(new Promise<void>((ended) => this.launch(job, { settle, ended }, deliver, reject)));
        }),
    );
    try {
      await Promise.all(runs);
    } catch (error) {
      throw this.abort?.aborted ? new AbortError() : error;
    } finally {
      unsubscribe?.();
      this.halt();
      await Promise.all(ends);
    }
    if (this.abort?.aborted) throw new AbortError();
  }

  private launch(job: PoolJob, end: JobEnd, deliver: (message: Message) => void, fail: (error: Error) => void): void {
    if (this.halted) return finish(end, null);
    this.waiting.add(end);
    this.pool.lease((thread) => {
      // Halted meanwhile: the job was settled then, the thread goes back.
      if (!this.waiting.delete(end)) return this.pool.free(thread);
      this.running.add(thread);
      thread.start(
        { job, stop: this.stop },
        {
          onMessage: (message) => {
            if (this.halted || message.type === "stopped") return;
            try {
              deliver(message as Message);
            } catch (error) {
              // The thread still comes back once its job has ended.
              fail(error instanceof Error ? error : new Error(String(error)));
            }
          },
          onError: (error) => {
            if (!this.halted) fail(error);
          },
          onEnd: (exitCode) => {
            this.running.delete(thread);
            finish(end, exitCode);
          },
        },
      );
    });
  }

  private stopAll(resolve: () => void): void {
    this.stoppedAll = true;
    this.halt();
    resolve();
  }

  private halt(): void {
    if (this.halted) return;
    this.halted = true;
    raiseStop(this.stop);
    for (const end of this.waiting) finish(end, null);
    this.waiting.clear();
    for (const thread of this.running) thread.drain(this.graceMs);
  }
}

function finish(end: JobEnd, exitCode: number | null): void {
  end.settle(exitCode);
  end.ended();
}

import { Worker } from "node:worker_threads";
import { AbortError, AbortFlag } from "../../domain/cancel/AbortFlag";

export interface WorkerControl {
  resolve(): void;
  reject(error: unknown): void;
  /** Stops every worker now and counts the run as finished. */
  stopAll(): void;
}

/** Runs one worker per job and waits for all of them. An abort terminates
 *  them at once and rejects with an AbortError. Whatever happens, the run
 *  ends only once every thread is gone: their file descriptors are
 *  released then, and Windows refuses to rename a file still open. */
export async function runWorkers<Job, Message>(
  script: string,
  jobs: readonly Job[],
  onMessage: (message: Message, index: number, control: WorkerControl) => void,
  abort?: AbortFlag,
): Promise<void> {
  const workers: Worker[] = [];
  let stopped = false;
  const terminateAll = (): void => {
    for (const worker of workers) worker.terminate().catch(() => undefined);
  };
  const runs = jobs.map(
    (job, index) =>
      new Promise<void>((resolve, reject) => {
        const worker = new Worker(script, { workerData: job });
        workers.push(worker);
        const stopAll = (): void => {
          stopped = true;
          terminateAll();
          resolve();
        };
        worker.on("message", (message: Message) => onMessage(message, index, { resolve, reject, stopAll }));
        worker.on("error", reject);
        // A worker that exits without a word (stopped, crashed, killed)
        // must not leave the run pending.
        worker.on("exit", (code) => {
          if (stopped) resolve();
          else if (abort?.aborted) reject(new AbortError());
          else reject(new Error(`Worker #${index} exited unexpectedly (code ${code})`));
        });
      }),
  );
  const unsubscribe = abort?.onAbort(terminateAll);
  try {
    await Promise.all(runs);
  } catch (error) {
    terminateAll();
    throw abort?.aborted ? new AbortError() : error;
  } finally {
    unsubscribe?.();
    await Promise.all(workers.map((worker) => worker.terminate().catch(() => undefined)));
  }
  if (abort?.aborted) throw new AbortError();
}

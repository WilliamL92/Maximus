import { Worker } from "node:worker_threads";

export interface WorkerControl {
  resolve(): void;
  reject(error: unknown): void;
  /** Stops the worker now and counts it as finished. */
  stop(): void;
}

/** Runs one worker per job and waits for all of them; whatever happens,
 *  every worker is stopped at the end. */
export async function runWorkers<Job, Message>(
  script: string,
  jobs: readonly Job[],
  onMessage: (message: Message, index: number, control: WorkerControl) => void,
): Promise<void> {
  const workers: Worker[] = [];
  const runs = jobs.map(
    (job, index) =>
      new Promise<void>((resolve, reject) => {
        const worker = new Worker(script, { workerData: job });
        workers.push(worker);
        const stop = () => {
          worker.terminate().catch(() => undefined);
          resolve();
        };
        worker.on("message", (message: Message) => onMessage(message, index, { resolve, reject, stop }));
        worker.on("error", reject);
        // Code 1 is a terminate(); a worker that dies any other way without
        // a word must not hang the whole run.
        worker.on("exit", (code) => {
          if (code !== 0 && code !== 1) resolve();
        });
      }),
  );
  try {
    await Promise.all(runs);
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate().catch(() => undefined)));
  }
}

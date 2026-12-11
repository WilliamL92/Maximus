import { parentPort } from "node:worker_threads";
import { MaximusError } from "../../domain/errors/MaximusError";
import { runIndexJob } from "./run-index-job";
import { runReplaceJob } from "./run-replace-job";
import { runSearchJob } from "./run-search-job";
import { JobStopped, StopSignal } from "./stop-signal";
import { errorText, JobChannel, JobFailure, JobResult, PoolJob, PoolTask } from "./worker-jobs";

function failureOf(error: unknown): JobFailure {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  const maximusCode = error instanceof MaximusError ? error.maximusCode : undefined;
  return { type: "error", message: errorText(error), code: typeof code === "string" ? code : undefined, maximusCode };
}

function run(job: PoolJob, channel: JobChannel): JobResult {
  channel.stop.check();
  if (job.kind === "index") return runIndexJob(job, channel);
  if (job.kind === "search") return runSearchJob(job, channel);
  return runReplaceJob(job, channel);
}

/** A thread of the pool runs the jobs it is given one at a time, and posts
 *  each one's last message once its files are closed: the host may rename
 *  the file as soon as every job of a run has ended. The reads are
 *  synchronous on purpose: this thread does nothing else, and async reads
 *  would queue every worker of every editor behind libuv's 4 threads. */
parentPort?.on("message", ({ job, stop }: PoolTask) => {
  const channel: JobChannel = { post: (message, transfer = []) => parentPort?.postMessage(message, transfer), stop: new StopSignal(stop) };
  let result: JobResult;
  try {
    result = run(job, channel);
  } catch (error) {
    result = { message: error instanceof JobStopped ? { type: "stopped" } : failureOf(error) };
  }
  parentPort?.postMessage(result.message, result.transfer ?? []);
});

import { closeSync, openSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { HitBatcher } from "./hit-batcher";
import { LiteralScanner } from "./LiteralScanner";
import { RegexScanner } from "./RegexScanner";
import { SearchProgress } from "./scan-range";
import { errorText, SearchJob, SearchWorkerMessage } from "./worker-jobs";

const job = workerData as SearchJob;

function post(message: SearchWorkerMessage, transfer: ArrayBuffer[] = []): void {
  parentPort?.postMessage(message, transfer);
}

/** Searches the job's range, which starts on a line start: the worker
 *  never looks outside it. The reads are synchronous on purpose: this
 *  thread does nothing else, and async reads would queue every worker of
 *  every editor behind libuv's 4 threads. */
function search(): void {
  const hits = new HitBatcher(job.wideLines, (batch, transfer) => post({ type: "hits", workerId: job.workerId, ...batch }, transfer));
  const progress = new SearchProgress((bytesProcessed) => post({ type: "progress", bytesProcessed }));
  const descriptor = openSync(job.filePath, "r");
  try {
    const scanner = job.isRegex
      ? new RegexScanner({ source: job.regexSource ?? "", flags: job.regexFlags ?? "" }, hits)
      : new LiteralScanner(job, hits);
    scanner.scan(descriptor, job, progress);
  } finally {
    closeSync(descriptor);
  }
  hits.flush();
  post({ type: "done" });
}

try {
  search();
} catch (error) {
  post({ type: "error", message: errorText(error) });
}

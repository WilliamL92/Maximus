import { open } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import { HitBatcher } from "./hit-batcher";
import { LiteralScanner } from "./LiteralScanner";
import { RegexScanner } from "./RegexScanner";
import { errorText, SearchJob, SearchWorkerMessage } from "./worker-jobs";

const job = workerData as SearchJob;

function post(message: SearchWorkerMessage, transfer: ArrayBuffer[] = []): void {
  parentPort?.postMessage(message, transfer);
}

async function search(): Promise<void> {
  const hits = new HitBatcher((batch) =>
    post({ type: "hits", workerId: job.workerId, ...batch }, [batch.lines.buffer, batch.cols.buffer, batch.lens.buffer]),
  );
  const onChunk = (bytesProcessed: number) => post({ type: "progress", bytesProcessed });
  const file = await open(job.filePath, "r");
  try {
    const scanner = job.isRegex
      ? new RegexScanner({ source: job.regexSource ?? "", flags: job.regexFlags ?? "" }, hits)
      : new LiteralScanner(job, hits);
    await scanner.scan(file, job, onChunk);
  } finally {
    await file.close();
  }
  hits.flush();
  post({ type: "done" });
}

search().catch((error: unknown) => post({ type: "error", message: errorText(error) }));

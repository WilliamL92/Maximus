import { closeSync, openSync } from "node:fs";
import { HitChunk } from "../../domain/search/HitStore";
import { FirstHit, FirstHitFound, HitBatcher } from "./hit-batcher";
import { LiteralScanner } from "./LiteralScanner";
import { RegexScanner } from "./RegexScanner";
import { SearchProgress } from "./scan-range";
import { JobChannel, JobResult, SearchJob } from "./worker-jobs";

/** Searches the job's range, which starts on a line start: the job never
 *  looks outside it. */
export function runSearchJob(job: SearchJob, channel: JobChannel): JobResult {
  const send = (batch: HitChunk, transfer: ArrayBuffer[]): void => channel.post({ type: "hits", workerId: job.workerId, ...batch }, transfer);
  const hits = job.first ? new FirstHit(job.first, job.wideLines, send) : new HitBatcher(job.wideLines, send);
  const progress = new SearchProgress((bytesProcessed) => channel.post({ type: "progress", bytesProcessed }), channel.stop);
  const descriptor = openSync(job.filePath, "r");
  try {
    const scanner = job.isRegex
      ? new RegexScanner({ source: job.regexSource ?? "", flags: job.regexFlags ?? "" }, hits)
      : new LiteralScanner(job, hits);
    scanner.scan(descriptor, job, progress);
  } catch (error) {
    if (!(error instanceof FirstHitFound)) throw error;
  } finally {
    closeSync(descriptor);
  }
  hits.flush();
  return { message: { type: "done" } };
}

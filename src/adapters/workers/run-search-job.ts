import { closeSync, openSync } from "node:fs";
import { BlockCounter, HitPicker, HitSink, PickComplete } from "./hit-sinks";
import { LiteralScanner } from "./LiteralScanner";
import { RegexScanner } from "./RegexScanner";
import { SearchProgress } from "./scan-range";
import { JobChannel, JobResult, SearchJob } from "./worker-jobs";

/** Searches the job's range, which starts on a line start: the job never
 *  looks outside it. It counts the hits of each anchor's block, or keeps
 *  those its pick asks for. */
export function runSearchJob(job: SearchJob, channel: JobChannel): JobResult {
  const hits: HitSink = job.pick ? new HitPicker(job.pick) : new BlockCounter(job.marks.lines);
  const progress = new SearchProgress((bytesProcessed) => channel.post({ type: "progress", bytesProcessed, found: hits.found }), channel.stop);
  const descriptor = openSync(job.filePath, "r");
  try {
    const scanner = job.isRegex
      ? new RegexScanner({ source: job.regexSource ?? "", flags: job.regexFlags ?? "" }, hits)
      : new LiteralScanner(job, hits);
    scanner.scan(descriptor, job, progress);
  } catch (error) {
    if (!(error instanceof PickComplete)) throw error;
  } finally {
    closeSync(descriptor);
  }
  return hits.result();
}

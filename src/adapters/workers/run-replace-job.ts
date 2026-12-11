import { closeSync, fdatasyncSync, fstatSync, openSync } from "node:fs";
import { MaximusError } from "../../domain/errors/MaximusError";
import { applyTempAttrsSync, tempCreateMode } from "../fs/temp-attrs";
import { LiteralReplacer } from "./LiteralReplacer";
import { RegexReplacer } from "./RegexReplacer";
import { ReplaceProgress } from "./replace-progress";
import { ReplaceSink } from "./ReplaceSink";
import { JobChannel, JobResult, ReplaceJob } from "./worker-jobs";

function engineFor(job: ReplaceJob, sink: ReplaceSink, progress: ReplaceProgress): { run(source: number): void } {
  if (job.literal) return new LiteralReplacer(job.literal, sink, progress);
  if (!job.regex) throw new Error("Replace All without a pattern");
  return new RegexReplacer(new RegExp(job.regex.source, job.regex.flags), job.regex.template, sink, progress);
}

function closeQuietly(descriptor: number): void {
  try {
    closeSync(descriptor);
  } catch {
    // Already closed: the job is failing anyway.
  }
}

/** Writes the replaced file to the temporary path; the main thread renames
 *  it. Both files are closed before the job's last message, so a job that
 *  stopped or failed never leaves a handle that would block the rename on
 *  Windows. */
export function runReplaceJob(job: ReplaceJob, channel: JobChannel): JobResult {
  const source = openSync(job.sourcePath, "r");
  let target = -1;
  try {
    // 'wx' = O_CREAT | O_EXCL: a pre-existing file or link makes it fail.
    target = openSync(job.tempPath, "wx", tempCreateMode(job.attrs));
    applyTempAttrsSync(target, job.attrs);
    const sink = new ReplaceSink(target, job.step);
    const report = (bytesProcessed: number, replacements: number): void => channel.post({ type: "progress", bytesProcessed, replacements });
    const progress = new ReplaceProgress(report, channel.stop);
    engineFor(job, sink, progress).run(source);
    sink.flush();
    if (progress.replacements > 0) {
      // On request the bytes are on stable storage before the rename.
      if (job.durable) fdatasyncSync(target);
      if (fstatSync(target).size !== sink.written) {
        throw new MaximusError("incompleteWrite", "The file could not be written completely (disk full?). The original file is unchanged.");
      }
    }
    // A network file system may report a failed write only here.
    closeSync(target);
    target = -1;
    const anchors = Float64Array.from(sink.anchors);
    const { written: size, newlines, lastByte } = sink;
    return { message: { type: "done", replacements: progress.replacements, size, newlines, lastByte, anchors }, transfer: [anchors.buffer] };
  } finally {
    if (target !== -1) closeQuietly(target);
    closeQuietly(source);
  }
}

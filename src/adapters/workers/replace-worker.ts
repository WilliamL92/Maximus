import { closeSync, fdatasyncSync, fstatSync, openSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { MaximusError } from "../../domain/errors/MaximusError";
import { applyTempAttrsSync, tempCreateMode } from "../fs/temp-attrs";
import { LiteralReplacer } from "./LiteralReplacer";
import { RegexReplacer } from "./RegexReplacer";
import { ReplaceProgress } from "./replace-progress";
import { ReplaceSink } from "./ReplaceSink";
import { errorText, ReplaceJob, ReplaceWorkerMessage } from "./worker-jobs";

const job = workerData as ReplaceJob;

function post(message: ReplaceWorkerMessage, transfer: ArrayBuffer[] = []): void {
  parentPort?.postMessage(message, transfer);
}

function engineFor(sink: ReplaceSink, progress: ReplaceProgress): { run(source: number): void } {
  if (job.literal) return new LiteralReplacer(job.literal, sink, progress);
  if (!job.regex) throw new Error("Replace All without a pattern");
  return new RegexReplacer(new RegExp(job.regex.source, job.regex.flags), job.regex.template, sink, progress);
}

/** Writes the replaced file to the temporary path; the main thread
 *  renames it. A worker's descriptors close when it exits or is
 *  terminated, so an abort never leaves a handle that would block the
 *  rename on Windows. */
function replace(): void {
  const source = openSync(job.sourcePath, "r");
  let target = -1;
  try {
    // 'wx' = O_CREAT | O_EXCL: a pre-existing file or link makes it fail.
    target = openSync(job.tempPath, "wx", tempCreateMode(job.attrs));
    applyTempAttrsSync(target, job.attrs);
    const sink = new ReplaceSink(target, job.step);
    const progress = new ReplaceProgress((bytesProcessed, replacements) => post({ type: "progress", bytesProcessed, replacements }));
    engineFor(sink, progress).run(source);
    sink.flush();
    if (progress.replacements > 0) {
      // On request the bytes are on stable storage before the rename.
      if (job.durable) fdatasyncSync(target);
      if (fstatSync(target).size !== sink.written) {
        throw new MaximusError("incompleteWrite", "The file could not be written completely (disk full?). The original file is unchanged.");
      }
    }
    closeSync(target);
    target = -1;
    const anchors = Float64Array.from(sink.anchors);
    const { written: size, newlines, lastByte } = sink;
    post({ type: "done", replacements: progress.replacements, size, newlines, lastByte, anchors }, [anchors.buffer]);
  } finally {
    if (target !== -1) closeQuietly(target);
    closeQuietly(source);
  }
}

function closeQuietly(descriptor: number): void {
  try {
    closeSync(descriptor);
  } catch {
    // Already closed: the worker is ending anyway.
  }
}

try {
  replace();
} catch (error) {
  const code = (error as { code?: unknown }).code;
  const maximusCode = error instanceof MaximusError ? error.maximusCode : undefined;
  post({ type: "error", message: errorText(error), code: typeof code === "string" ? code : undefined, maximusCode });
}

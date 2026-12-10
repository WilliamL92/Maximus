import { stat } from "node:fs/promises";
import { join } from "node:path";
import { ReplaceEngine, ReplaceHooks, ReplaceOutcome } from "../../application/ports/ReplaceEngine";
import { AbortError } from "../../domain/cancel/AbortFlag";
import { MaximusError, MaximusErrorCode } from "../../domain/errors/MaximusError";
import { mergeAnchors } from "../../domain/index/merge-anchors";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { replaceMatcher } from "../../domain/search/matcher";
import { ReplaceQuery } from "../../protocol/WebviewRequest";
import { tempAttrsFor } from "../fs/temp-attrs";
import { commitTemp, discardTemp } from "../fs/temp-file";
import { tempPathFor, trackTemp } from "../fs/temp-path";
import { assertReplaceable, resolveWriteTarget } from "../fs/write-target";
import { replaceEngineOf } from "./replace-job";
import { runWorkers } from "./run-workers";
import { ReplaceJob, ReplaceWorkerMessage } from "./worker-jobs";

type Done = Extract<ReplaceWorkerMessage, { type: "done" }>;

const reportIntervalMs = 80;

function workerError(message: Extract<ReplaceWorkerMessage, { type: "error" }>): Error {
  if (message.maximusCode) return new MaximusError(message.maximusCode as MaximusErrorCode, message.message);
  return Object.assign(new Error(message.message), message.code ? { code: message.code } : {});
}

/** Replace All in a worker that writes a temporary file next to the file
 *  and finds the new file's anchors as it writes; the file is then
 *  renamed over and its index installed. Nothing matched: the file is not
 *  touched at all. */
export class WorkerReplaceEngine implements ReplaceEngine {
  constructor(private readonly script = join(__dirname, "replace-worker.js")) {}

  async replaceAll(file: { path: string; index: SparseLineIndex }, query: ReplaceQuery, hooks: ReplaceHooks): Promise<ReplaceOutcome> {
    const matcher = replaceMatcher(query);
    if (!matcher) return { replacements: 0, changed: false };
    if (hooks.abort?.aborted) throw new AbortError();
    const target = await resolveWriteTarget(file.path);
    if (!target.stat) throw new MaximusError("fileGone", "The file no longer exists.");
    await assertReplaceable(target);
    const totalBytes = target.stat.size;
    const tempPath = tempPathFor(target.path);
    trackTemp(tempPath);
    const job: ReplaceJob = {
      sourcePath: target.path,
      tempPath,
      attrs: tempAttrsFor(target),
      step: file.index.step,
      ...replaceEngineOf(query, matcher),
      durable: hooks.durable === true,
    };
    try {
      const done = await this.run(job, totalBytes, hooks);
      if (done.replacements === 0) {
        await discardTemp(tempPath);
        hooks.onProgress?.(totalBytes, totalBytes, 0);
        return { replacements: 0, changed: false };
      }
      if ((await stat(tempPath)).size !== done.size) {
        throw new MaximusError("incompleteWrite", "The file could not be written completely (disk full?). The original file is unchanged.");
      }
      hooks.onProgress?.(totalBytes, totalBytes, done.replacements);
      await hooks.beforeCommit?.();
      await commitTemp(tempPath, target.path, hooks.durable === true);
      const segment = { count: done.newlines, anchors: done.anchors };
      file.index.install({ ...mergeAnchors([segment], file.index.step, done.size), size: done.size, endsWithNewline: done.lastByte === 0x0a });
      return { replacements: done.replacements, changed: true };
    } catch (error) {
      await discardTemp(tempPath);
      throw hooks.abort?.aborted ? new AbortError() : error;
    }
  }

  /** Runs the worker; settles once its thread is gone, its handles too. */
  private async run(job: ReplaceJob, totalBytes: number, hooks: ReplaceHooks): Promise<Done> {
    const result: { done?: Done } = {};
    let lastReport = 0;
    await runWorkers<ReplaceJob, ReplaceWorkerMessage>(this.script, [job], (message, _index, control) => {
      if (message.type === "progress") {
        const now = Date.now();
        if (now - lastReport <= reportIntervalMs) return;
        lastReport = now;
        hooks.onProgress?.(Math.min(totalBytes, message.bytesProcessed), totalBytes, message.replacements);
      } else if (message.type === "done") {
        result.done = message;
        control.resolve();
      } else {
        control.reject(workerError(message));
      }
    }, hooks.abort);
    if (!result.done) throw new Error("Replace worker ended without a result");
    return result.done;
  }
}

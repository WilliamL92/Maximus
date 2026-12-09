import * as fs from 'fs';
import * as path from 'path';
import { Worker } from 'worker_threads';
import { SparseLineIndex } from './lineIndex';
import { AbortError, AbortFlag } from './parallelism';
import { hasNonAscii, isWordByte } from './byteScan';
import {
  assertReplaceable,
  commitTmp,
  discardTmp,
  makeTmpPath,
  resolveWriteTarget,
  tmpAttrsFor,
  trackTmp,
} from './atomicFile';
import { ReplaceOptions, matcherSource, replacementTemplate } from './search';

export interface ReplaceAllHooks {
  onProgress?: (bytesProcessed: number, totalBytes: number, replacements: number) => void;
  /**
   * Called once the new content is completely written, right before it
   * is renamed over the file. The caller must release every handle it
   * holds on the file here (Windows refuses to replace a file that is
   * open anywhere).
   */
  beforeCommit?: () => Promise<void>;
  abort?: AbortFlag;
  /** Wait until the new content is on stable storage before it replaces
   *  the file (see `SaveOptions.durable`). */
  durable?: boolean;
}

export interface ReplaceAllResult {
  replacements: number;
  totalLines: number;
  totalBytes: number;
  /** false when nothing matched: the file was not touched at all. */
  changed: boolean;
}

/**
 * Can the query be replaced on raw bytes with exactly the result the
 * RegExp engine would give? Only then is the (much faster, binary-safe)
 * literal engine used.
 */
function literalEngineApplies(opts: ReplaceOptions, needle: Buffer): boolean {
  if (opts.isRegex) return false;
  // A query that does not survive a UTF-8 round trip (lone surrogate) can
  // never match decoded text.
  if (needle.toString('utf8') !== opts.query) return false;
  // Line terminators are not part of a line: such a query follows the
  // per-line rules of the RegExp engine.
  if (needle.includes(0x0a) || needle.includes(0x0d)) return false;
  // Case-insensitive matching of non-ASCII letters needs Unicode folding.
  if (!opts.caseSensitive && hasNonAscii(needle)) return false;
  // `\b` only means "no word character next to it" when the query itself
  // starts and ends with a word character.
  if (opts.wholeWord && !(isWordByte(needle[0]) && isWordByte(needle[needle.length - 1]))) return false;
  return true;
}

/**
 * Replaces every occurrence of `opts.query` in the file.
 *
 * The work happens in a worker thread that writes the result to a
 * temporary file; this function then renames it over the original and
 * installs the new sparse index (computed by the worker while writing).
 * When nothing matches, the file is left untouched.
 */
export async function replaceAllInFile(
  filePath: string,
  index: SparseLineIndex,
  opts: ReplaceOptions,
  hooks: ReplaceAllHooks = {}
): Promise<ReplaceAllResult> {
  const unchanged = (): ReplaceAllResult => ({
    replacements: 0,
    totalLines: index.totalLines,
    totalBytes: index.eofOffset,
    changed: false,
  });
  const matcher = matcherSource(opts);
  if (!matcher) return unchanged();
  // Validation only: the pattern is compiled here, never executed.
  try { new RegExp(matcher.source, matcher.flags); }
  catch (e: any) { throw new Error('Invalid regex: ' + e.message); }
  if (hooks.abort?.aborted) throw new AbortError();

  const target = await resolveWriteTarget(filePath);
  if (!target.stat) throw new Error('The file no longer exists.');
  await assertReplaceable(target);
  const totalBytes = target.stat.size;

  const needle = Buffer.from(opts.query, 'utf8');
  const literal = literalEngineApplies(opts, needle);

  const tmpPath = makeTmpPath(target.path);
  trackTmp(tmpPath);
  const workerData = {
    srcPath: target.path,
    tmpPath,
    attrs: tmpAttrsFor(target),
    step: index.step,
    engine: literal ? 'literal' : 'regex',
    needle: literal ? needle : undefined,
    caseInsensitive: !opts.caseSensitive,
    wholeWord: !!opts.wholeWord,
    replacement: literal ? Buffer.from(opts.replacement, 'utf8') : undefined,
    regexSource: literal ? undefined : matcher.source,
    regexFlags: literal ? undefined : matcher.flags,
    template: literal ? undefined : replacementTemplate(opts),
    durable: !!hooks.durable,
  };

  interface Done {
    replacements: number;
    size: number;
    newlines: number;
    lastByte: number;
    anchors: Float64Array;
  }

  const worker = new Worker(path.join(__dirname, 'replaceWorker.js'), { workerData });
  const unsubscribe = hooks.abort
    ? hooks.abort.onAbort(() => { worker.terminate().catch(() => undefined); })
    : undefined;
  let done: Done;
  try {
    done = await new Promise<Done>((resolve, reject) => {
      let settled = false;
      let lastReport = 0;
      const finish = (err: Error | null, value?: Done) => {
        if (settled) return;
        settled = true;
        if (err) reject(err); else resolve(value!);
      };
      worker.on('message', (msg: any) => {
        if (msg.type === 'progress') {
          const now = Date.now();
          if (hooks.onProgress && now - lastReport > 80) {
            lastReport = now;
            hooks.onProgress(Math.min(totalBytes, msg.bytesProcessed), totalBytes, msg.replacements);
          }
        } else if (msg.type === 'done') {
          finish(null, msg as Done);
        } else if (msg.type === 'error') {
          const err = new Error(msg.message) as NodeJS.ErrnoException;
          if (typeof msg.code === 'string') err.code = msg.code;
          finish(err);
        }
      });
      worker.on('error', (e) => finish(e));
      // A worker that exits without having reported (terminated on abort,
      // crashed, killed) must never leave this promise pending.
      worker.on('exit', (code) => {
        finish(hooks.abort?.aborted ? new AbortError() : new Error(`Replace worker exited unexpectedly (code ${code})`));
      });
    });
    // The thread must be gone (its file handles with it) before the rename.
    await worker.terminate().catch(() => undefined);
    if (hooks.abort?.aborted) throw new AbortError();

    if (done.replacements === 0) {
      await discardTmp(tmpPath);
      if (hooks.onProgress) hooks.onProgress(totalBytes, totalBytes, 0);
      return unchanged();
    }
    if ((await fs.promises.stat(tmpPath)).size !== done.size) {
      throw new Error('The file could not be written completely (disk full?). The original file is unchanged.');
    }
    if (hooks.onProgress) hooks.onProgress(totalBytes, totalBytes, done.replacements);
    if (hooks.beforeCommit) await hooks.beforeCommit();
    await commitTmp(tmpPath, target.path, !!hooks.durable);
  } catch (e) {
    await worker.terminate().catch(() => undefined);
    await discardTmp(tmpPath);
    throw hooks.abort?.aborted ? new AbortError() : e;
  } finally {
    if (unsubscribe) unsubscribe();
  }

  // The worker saw every byte it wrote: the index of the new file is ready.
  const step = index.step;
  const n = done.anchors.length;
  const anchorLines: number[] = [0];
  const anchorOffsets: number[] = [0];
  for (let j = 0; j < n; j++) {
    const off = done.anchors[j];
    // A newline that is the very last byte of the file starts no line.
    if (off >= done.size) break;
    anchorLines.push((j + 1) * step);
    anchorOffsets.push(off);
  }
  index.install(anchorLines, anchorOffsets, done.newlines, done.size, done.lastByte === 0x0a);
  return {
    replacements: done.replacements,
    totalLines: index.totalLines,
    totalBytes: index.eofOffset,
    changed: true,
  };
}

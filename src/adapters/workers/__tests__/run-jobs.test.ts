import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runIndexJob } from "../run-index-job";
import { runReplaceJob } from "../run-replace-job";
import { runSearchJob } from "../run-search-job";
import { JobStopped, newStopCell, raiseStop, StopSignal } from "../stop-signal";
import { IndexJob, JobChannel, ReplaceJob, SearchJob, WorkerReply } from "../worker-jobs";

const dir = mkdtempSync(join(tmpdir(), "maximus-jobs-"));
const file = join(dir, "lines.txt");
// Over 2 MB: more than one read for every job.
writeFileSync(file, "alpha\nbeta\nalpha beta\n".repeat(100_000));
const size = statSync(file).size;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function channel(stopped: boolean): JobChannel & { posted: WorkerReply[] } {
  const cell = newStopCell();
  if (stopped) raiseStop(cell);
  const posted: WorkerReply[] = [];
  return { posted, post: (message) => posted.push(message), stop: new StopSignal(cell) };
}

/** The lowest free descriptor: the one the next open gets. */
function freeDescriptor(): number {
  const descriptor = openSync(file, "r");
  closeSync(descriptor);
  return descriptor;
}

const indexJob: IndexJob = { kind: "index", filePath: file, startByte: 0, endByte: size, workerId: 0, step: 1000 };
const searchJob: SearchJob = {
  kind: "search",
  filePath: file,
  startByte: 0,
  endByte: size,
  workerId: 0,
  startLine: 0,
  marks: { offsets: Float64Array.of(0), lines: Float64Array.of(0) },
  needle: Buffer.from("beta"),
  caseInsensitive: false,
  wholeWord: false,
  isRegex: false,
  wideLines: false,
};
const replaceJob = (tempPath: string): ReplaceJob => ({
  kind: "replace",
  sourcePath: file,
  tempPath,
  attrs: { mode: null, uid: -1, gid: -1 },
  step: 1000,
  literal: { needle: Buffer.from("beta"), replacement: Buffer.from("gamma"), caseInsensitive: false, wholeWord: false },
  durable: false,
});

describe("pooled jobs", () => {
  const runs: Array<[string, (job: JobChannel, n: number) => unknown]> = [
    ["index", (c) => runIndexJob(indexJob, c)],
    ["search", (c) => runSearchJob(searchJob, c)],
    ["replace", (c, n) => runReplaceJob(replaceJob(join(dir, `out-${n}.txt`)), c)],
  ];

  it.each(runs)("a %s job asked to stop ends at its next read, its files closed", (_kind, run) => {
    const before = freeDescriptor();
    expect(() => run(channel(true), 1)).toThrow(JobStopped);
    expect(freeDescriptor()).toBe(before);
  });

  it.each(runs)("a %s job returns its last message with its files closed", (_kind, run) => {
    const before = freeDescriptor();
    const result = run(channel(false), 2) as { message: WorkerReply };
    expect(result.message.type).toBe("done");
    expect(freeDescriptor()).toBe(before);
  });

  it("finds every line feed, every hit and every replacement", () => {
    const search = channel(false);
    const index = runIndexJob(indexJob, channel(false)).message;
    runSearchJob(searchJob, search);
    const replaced = runReplaceJob(replaceJob(join(dir, "out-3.txt")), channel(false)).message;
    expect(index).toMatchObject({ type: "done", count: 300_000 });
    const hits = search.posted.filter((message) => message.type === "hits");
    expect(hits.reduce((sum, batch) => sum + batch.count, 0)).toBe(200_000);
    expect(replaced).toMatchObject({ type: "done", replacements: 200_000 });
    expect(readFileSync(join(dir, "out-3.txt"), "utf8")).toBe("alpha\ngamma\nalpha gamma\n".repeat(100_000));
  });
});

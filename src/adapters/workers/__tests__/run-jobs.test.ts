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
};
/** Ten blocks of 30,000 lines: 10,000 times the 22 bytes of three lines. */
const tenBlocks = {
  offsets: Float64Array.from({ length: 10 }, (_, k) => k * 220_000),
  lines: Float64Array.from({ length: 10 }, (_, k) => k * 30_000),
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
    const index = runIndexJob(indexJob, channel(false)).message;
    const counted = runSearchJob(searchJob, channel(false)).message;
    const replaced = runReplaceJob(replaceJob(join(dir, "out-3.txt")), channel(false)).message;
    expect(index).toMatchObject({ type: "done", count: 300_000 });
    expect(counted).toEqual({ type: "done", blocks: Float64Array.of(200_000) });
    expect(replaced).toMatchObject({ type: "done", replacements: 200_000 });
    expect(readFileSync(join(dir, "out-3.txt"), "utf8")).toBe("alpha\ngamma\nalpha gamma\n".repeat(100_000));
  });

  it("counts the hits of each anchor's block, literal or regex", () => {
    const blocks = Float64Array.from({ length: 10 }, () => 20_000);
    const regex = { isRegex: true, regexSource: "b.ta", regexFlags: "g" };
    expect(runSearchJob({ ...searchJob, marks: tenBlocks }, channel(false)).message).toEqual({ type: "done", blocks });
    expect(runSearchJob({ ...searchJob, ...regex, marks: tenBlocks }, channel(false)).message).toEqual({ type: "done", blocks });
  });

  it("keeps the hits a pick asks for, and only those", () => {
    const pick = (from: number, skip: number, max: number, untilLine: number) =>
      runSearchJob({ ...searchJob, pick: { from: { line: from, col: 0 }, skip, max, untilLine } }, channel(false)).message;
    const picked = (before: number, hits: number[][]) => ({
      type: "done",
      picked: { before, count: hits.length, lines: Float64Array.from(hits, (hit) => hit[0]), cols: Float64Array.from(hits, (hit) => hit[1]), lens: Float64Array.from(hits, () => 4) },
    });
    expect(pick(4, 1, 3, Infinity)).toEqual(picked(3, [[5, 6], [7, 0], [8, 6]]));
    expect(pick(0, 0, 2, Infinity)).toEqual(picked(0, [[1, 0], [2, 6]]));
    expect(pick(2, 0, 5, 4)).toMatchObject({ picked: { before: 1, count: 1 } });
  });
});

#!/usr/bin/env node
// Measures the README's performance table (performance skill, *README
// bench*): a release against this tree, on files of 1, 5 and 10 GB.
//   npm run bench:readme -- [--since <tag>] [--files <dir>]
//                           [--sizes 1,5,10] [--rounds 2]
// The release is the one the README's table names (`--since` changes it),
// built once in the files folder (samples/readme-bench by default). Each run
// writes a fresh file there, which the bench edits and rewrites, and deletes
// it: twice the largest size must be free. The builds run in turn and keep
// their best times; the table and the fingerprint of the code it measured go
// into README.md (ADR 0017). Other sizes or rounds only print the table.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, rmSync, statfsSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hotPathFingerprint } from "./hot-path.mjs";
import { baselineIn, intoReadme, tableSection } from "./readme-table.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const readmeFile = path.join(root, "README.md");
const files = path.resolve(option("files", path.join(root, "samples", "readme-bench")));
const sizes = option("sizes", "1,5,10").split(",").map(Number);
const rounds = Number(option("rounds", "2"));
const trial = sizes.join() !== "1,5,10" || rounds < 2;

function run(command, args, cwd = root) {
  return execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1 << 26 });
}

/** The out/ folder of a release, built once. */
function releaseBuild(tag) {
  const dir = path.join(files, `release-${tag}`);
  if (!existsSync(path.join(dir, "out", "extension.js"))) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const archive = `${dir}.tar`;
    run("git", ["archive", "--format=tar", `--output=${archive}`, tag]);
    run("tar", ["-xf", archive, "-C", dir]);
    rmSync(archive);
    symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"), "junction");
    run(process.execPath, ["tools/build-host.mjs"], dir);
  }
  return { key: "before", label: tag.replace(/^v/, ""), out: path.join(dir, "out") };
}

/** One build on a fresh file: the bench edits and rewrites it. */
function measure(build, size) {
  const file = path.join(files, "bench.log");
  run(process.execPath, ["tools/bench/bench-file.mjs", file, String(size * 1024)]);
  // On the disk before the clock starts: the first save that syncs would
  // otherwise also write what the generator left in the cache.
  const descriptor = openSync(file, "r+");
  fsyncSync(descriptor);
  closeSync(descriptor);
  try {
    const lines = run(process.execPath, ["tools/bench/bench.mjs", build.out, file, "--replace", "--json"]).trim().split("\n");
    return JSON.parse(lines[lines.length - 1]);
  } finally {
    rmSync(file, { force: true });
  }
}

function assertRoom() {
  const { bavail, bsize } = statfsSync(files);
  const needed = 2.2 * Math.max(...sizes) * 2 ** 30;
  if (bavail * bsize < needed) throw new Error(`The bench needs ${Math.ceil(needed / 2 ** 30)} GB free in ${files}.`);
}

const readme = readFileSync(readmeFile, "utf8");
const since = option("since", baselineIn(readme) ?? run("git", ["describe", "--tags", "--abbrev=0"]).trim());
mkdirSync(files, { recursive: true });
assertRoom();
const before = releaseBuild(since);
run(process.execPath, ["tools/build-host.mjs"]);
const after = { key: "after", label: "now", out: path.join(root, "out") };
const best = {};
for (const size of sizes) {
  for (let round = 0; round < rounds; round++) {
    // In turn, so neither build always runs first.
    for (const build of round % 2 ? [after, before] : [before, after]) {
      const times = measure(build, size);
      const kept = (best[`${size}:${build.key}`] ??= {});
      for (const [name, value] of Object.entries(times)) kept[name] = Math.min(kept[name] ?? Infinity, value);
      console.error(`${size} GB, ${build.label}, run ${round + 1}: ${JSON.stringify(times)}`);
    }
  }
}
const section = tableSection({ since, fingerprint: hotPathFingerprint(), sizes, rounds, best });
// Read again: the README may have changed during the hour of the run.
if (!trial) writeFileSync(readmeFile, intoReadme(readFileSync(readmeFile, "utf8"), section));
console.log(section);

#!/usr/bin/env node
// Builds the extension host: the entry point and each worker become one
// self-contained file in out/. Every search spawns a worker per core, and
// each one loads its whole module graph: a single file keeps that start
// cost flat (ADR 0010). `--watch` rebuilds on every change.
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workers = path.join(root, "src", "adapters", "workers");
const outdir = path.join(root, "out");
const options = {
  entryPoints: {
    extension: path.join(root, "src", "extension.ts"),
    "index-worker": path.join(workers, "index-worker.ts"),
    "search-worker": path.join(workers, "search-worker.ts"),
    "replace-worker": path.join(workers, "replace-worker.ts"),
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  // VS Code 1.85, the oldest the extension supports, runs Node 18.
  target: "node18",
  external: ["vscode"],
  outdir,
  sourcemap: true,
  logLevel: "warning",
};

rmSync(outdir, { recursive: true, force: true });
if (process.argv.includes("--watch")) {
  await (await esbuild.context(options)).watch();
} else {
  await esbuild.build(options);
}

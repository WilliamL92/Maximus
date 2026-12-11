# 0010: Bundled extension host and workers

- Status: Accepted (2026-12-09); amended by [0016](0016-workers-come-from-a-pool.md):
  the worker entries became one, `out/pool-worker.js`
- Scope: this repo

## Context

The host used to be compiled file by file with `tsc`, and each worker was a
single source file. Once the code was split into modules (ADR 0001), a
search worker loaded half a dozen files as it started. A search starts one
worker per core (28 on the bench machine): on a 200 MB file the median
search took 55 to 75 % longer than before, a fixed cost paid on every
search.

## Decision

`tools/build-host.mjs` bundles with esbuild, in CommonJS for Node 18 (the
runtime of VS Code 1.85, the oldest supported), `vscode` left external:

- `src/extension.ts` into `out/extension.js`;
- each worker entry into its own file, `out/index-worker.js` and
  `out/search-worker.js`, which the adapters find next to the bundle
  (`__dirname`).

`tsc` only type-checks (`npm run typecheck`). The webview is bundled the
same way (`tools/build-webview.mjs`) into `media/main.js` and
`media/main.css`, next to the highlight.js bundle. `out/` and `media/` are
build outputs, rebuilt by `npm run compile` and never committed.

## Consequences

- One file to load per worker: searches on 200 MB are now 10 to 20 % faster
  than the old build, and the package holds three host files.
- Source maps stay out of the package (`.vscodeignore`); the debugger uses
  them locally.
- A new worker is a new entry in `tools/build-host.mjs`.

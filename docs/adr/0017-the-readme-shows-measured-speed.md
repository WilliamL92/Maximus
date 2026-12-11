# 0017: The README shows measured speed, measured again with the code

- Status: Accepted (2026-12-11)
- Scope: this repo

## Context

Performance is the product (ADR 0009), and the README is the Marketplace
page. Its only figure was "a 2 GB file opens in ~3 seconds", measured once,
long before the code that does it today. The bench of the `performance`
skill compares two builds on one file, by hand, and its table in the skill
went stale with every change.

## Decision

1. **The README has a performance table**: open, four searches, Ctrl+D,
   jumps through the file, three saves, Replace All and peak memory, on
   files of 1, 5 and 10 GB, the latest release against this tree.
   `npm run bench:readme` (`tools/bench/readme-bench.mjs`) builds the
   release tag, writes each file afresh, runs `tools/bench/bench.mjs` on
   each build in turn, keeps the best of two runs and writes the table.
2. **The table names the code it measured**: a fingerprint of the hot path
   (`tools/bench/hot-path.mjs`: the workers, the byte scanners, the file
   adapters, the index, search, save and overlay rules, the use cases that
   open, read, search, save and replace, and the bench itself), taken from
   its tokens so that comments and spacing do not count.
3. **A test fails when the fingerprint no longer matches**
   (`src/test/bench/readme-bench.test.ts`, in `npm run check`): a change to
   the hot path is measured again and its table committed with it. AI
   agents read the rule at the start of every session (`repoRules` in
   `tools/quality/config.mjs`), in `CLAUDE.md` and in the Copilot
   instructions.

## Consequences

- A change to the hot path costs a bench run: about an hour on the 12 core
  laptop, and twice the largest file free on the disk (each run writes its
  file, which a save or Replace All then copies).
- The numbers come from one machine, named under the table; they compare
  two builds, they promise no absolute time.
- A change elsewhere (the webview, the words, the tests, the docs) needs no
  run.

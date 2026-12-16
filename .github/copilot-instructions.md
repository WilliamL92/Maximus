# Maximus: instructions for Copilot and other AI agents

> The authoritative guide is [CLAUDE.md](../CLAUDE.md); details live in
> `.claude/skills/<topic>/SKILL.md` and the reasons in `docs/adr/`. This file
> is the summary Copilot loads on every request. Scoped rules for the host,
> the workers and the webview are in `.github/instructions/`.

## Product

A VS Code custom editor that opens, browses, edits and searches text files of
several hundred GB without saturating RAM or disk. A 2 GB, 40-million-line
file opens, searches, edits and saves in seconds. No synchronous O(file size)
operation on the extension host's main thread, ever.

## Architecture

Two hexagons sharing `src/protocol/` (message types, the webview's English
words, the page markup):

- **Host**: `src/domain/` (pure rules: sparse index, edit overlay, hits,
  matchers, save planning, progress gates) ← `src/application/` (ports,
  `DocumentSession`, one use case class per action, `WebviewRouter`) ←
  `src/adapters/` (`fs/`, `workers/`, `vscode/`), wired by
  `src/composition/` and `src/extension.ts`.
- **Webview**: `src/webview/domain/` ← `application/` ← `adapters/`, `ui/`,
  wired by `src/webview/main.ts`.
- Builds: esbuild bundles `out/extension.js`, `out/pool-worker.js` (every
  worker job) and `media/main.js` + `media/main.css`.

## The engineering standard

1. Hexagonal dependency rule, checked by `tools/quality`.
2. Ports are interfaces; adapters and use cases are classes with injected
   dependencies, named after their role.
3. `camelCase` values, `PascalCase` types; `PascalCase.ts` for a class or type
   module, `kebab-case.ts` otherwise.
4. At most 150 lines per file, tests included.
5. Comments only for a non-obvious why (at most 20 % of a file).
6. No dead code (`knip`).
7. DRY and KISS.
8. 80 % lines, 70 % branches on domain and application (host and webview).
9. Latest stable versions; deviations justified in the `dependencies` skill.
10. Security gates block (npm audit high, gitleaks, ESLint security rules).
11. An ADR for every rule or architecture change.

Strict TypeScript: no `any`, no non-null `!`, no `@ts-ignore`, no
`eslint-disable` without a reason. The Definition of done is
`npm run check`.

## Repo rules

- Code, identifiers and commit messages in English.
- Never bypass git hooks; never run `vsce publish`; never push to `master` to
  try something (every push to `master` publishes).
- A user-visible change gets one short, non-technical bullet under
  `[Unreleased]` in `CHANGELOG.md`; no manual version bump.
- Every visible word goes through `vscode.l10n.t` (host) or
  `src/protocol/webview-text.ts` (webview) and exists in en, fr, de, es, ja and
  zh-cn (`l10n/`, `package.nls*.json`).
- No dash as punctuation in text users read (catalogues, release notes, the
  README, strings in code).
- Text fits at a 640×360 editor in all six languages (layout suite).
- The README's performance table follows the code: a change to the hot
  path (the files `tools/bench/hot-path.mjs` lists) reruns
  `npm run bench:readme` and commits the new table with it; `npm run check`
  fails until then (ADR 0017).

## Performance (ADR 0009)

- Never `readFile`/`readFileSync` the user's file; never `split("\n")` more
  than a chunk; never store the hits (`HitCounts`, `queryHitsRange`).
- Scans run in workers from one pool (`WorkerPool`, threads kept 20 s
  between jobs), one per core, on ranges aligned on index anchors; Replace
  All runs in a worker that returns the new file's anchors; typed arrays
  cross threads as transferables. Jobs open and close the file
  synchronously, stop at their next read when the run's stop cell is
  raised, and reuse their thread's buffers (ADR 0016).
- A progress bar moves on a new per mille, never on a timer, never one
  message per chunk (ADR 0020).
- Save in place when byte lengths hold; otherwise a binary rewrite with a
  ping-pong 16 MB copy, on a clone from the first edit on where the file
  system clones (ADR 0018); patch the index instead of rebuilding it, lines
  added and removed included.
- Every change to a document goes through its `TaskQueue`; every handle on
  the file is released before a rename (ADR 0014).
- In the webview, every scroll conversion goes through the domain's scroll
  mapping (compressed above 30 million pixels).
- Bench a hot-path change against the previous build:
  `node tools/bench/bench.mjs <out-dir> <file>`; more than 20 % slower must be
  justified. Then refresh the README table: `npm run bench:readme`.

## Security

- CSP: `default-src 'none'`, scripts by nonce from `crypto.randomBytes`, no
  `'unsafe-eval'`.
- Every value interpolated into the page is coerced (`Number` with bounds,
  `escapeHtml`, `JSON.stringify` with `<` escaped).
- File content is escaped before rendering; labels use `textContent`.
- Every webview message is validated in `WebviewRouter` (integers, line
  bounds, 8 MiB edits, 64 KiB queries) once per message.
- Errors reach the webview through `safeErrorMessage` only (first line, at
  most 500 characters, no stack).
- Temporary files `<file>.maximus-tmp-<ts>-<crypto hex>`, opened with `'wx'`,
  owner only, given the file's mode and owner before the rename, removed on
  every error path; a symbolic link is written through.
- A file another program rewrote since it was indexed is never written over;
  an edit carries the revision and the text it was made on (ADR 0014).
- User regexes run only in workers (search and Replace All).

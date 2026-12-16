# Maximus: repo guide for Claude

> This file is auto-loaded into every Claude conversation in this repo.
> Keep it short. Detail belongs in `.claude/skills/<topic>/SKILL.md`
> (loaded on demand when relevant).

## What this project is

**Maximus** is a VS Code extension that opens, browses, edits and searches
text files of any size (hundreds of GB) without loading them into memory.
It is a custom editor (`maximus.editor`, "Open With… > Maximus"): the
extension host indexes and reads the file, a webview draws only the lines in
view. Published on the VS Code Marketplace as `maximus1.maximus`; every push
to `master` publishes a new version (ADR 0011).

Stack: **TypeScript** on both sides, **Node `worker_threads`** for indexing
and search, **esbuild** bundles (ADR 0010), **highlight.js** in the webview,
**vitest** (unit, coverage, and a Chromium layout suite through Playwright).
Every tool on its latest stable version (`dependencies` skill).

[README.md](./README.md) is the Marketplace page: it is canonical for *what*
the extension does.

## Engineering standard (the prepaChess standard, adopted here)

Every change meets these rules. Gates enforce them (*Definition of done*
below), Claude Code hooks re-check every edit (*Guardrails*), the skills
explain how, and `docs/adr/` records why.

| # | Rule | Enforced by | Skill |
|---|------|-------------|-------|
| 1 | **Hexagonal architecture.** `domain` (pure rules) ← `application` (use cases, ports, state) ← `adapters` and `ui` (IO, frameworks). A composition root wires adapters into ports. Dependencies point inward only. Two hexagons: the extension host and the webview, sharing `src/protocol/`. | `tools/quality` architecture rule | `architecture` |
| 2 | **Object-oriented core, named design patterns.** Ports are interfaces; adapters and use cases are classes with constructor-injected dependencies, named after their role. | review + architecture rule | `code-quality` |
| 3 | **Naming.** Variables, functions, methods, parameters: `camelCase`. Classes, interfaces, types, enums: `PascalCase`. One file-name convention per language. | ESLint + `tools/quality` names rule | `code-quality` |
| 4 | **At most 150 lines per source file**, tests included. Split by responsibility, never by slicing. | `tools/quality` size rule, ESLint `max-lines` | `code-quality` |
| 5 | **Comments only for a non-obvious *why*.** No what-comments, no banners, no commented-out code. | `tools/quality` comments rule (at most 20 % of a file) | `code-quality` |
| 6 | **No dead code.** No unused file, export, dependency, parameter or branch. | `knip`, `noUnusedLocals` | `code-quality` |
| 7 | **DRY + KISS.** One source of truth; the simplest design that meets these rules. | review | `code-quality` |
| 8 | **80/20 tests.** A lean suite on the critical paths: at least 80 % lines and 70 % branches on `domain` + `application`, host and webview. | coverage gate | `testing` |
| 9 | **Latest versions.** Toolchains and packages on their latest stable release; every lag is justified in the `dependencies` skill. | Dependabot + review | `dependencies` |
| 10 | **Security gates.** Dependency audit, secret scan and the invariants of the `security` skill; CI blocks on high or critical findings. | CI `quality` workflow, ESLint | `security` |
| 11 | **Traceability.** A change to these rules or to the architecture gets an ADR in `docs/adr/`; code and the doc that describes it change in the same commit. | review | `docs/adr/README.md` |

How it reads in this stack:

- **TypeScript stays strict**: no `any`, no non-null `!`, no `@ts-ignore`, no
  `eslint-disable` without a one-line why. ES2020 target.
- **File names**: `PascalCase.ts` for a class or type module, `kebab-case.ts`
  otherwise; `.mjs`, `.js` and `.css` in kebab-case.
- **The webview has no framework**: its UI layer is plain DOM classes, wired
  by `src/webview/main.ts`.

## Definition of done

```bash
npm run check   # typecheck (host + webview) · eslint --max-warnings 0 · tools/quality · knip · vitest + 80/20 coverage gate · layout suite
```

CI runs the same gates, packages the extension and runs the security audits
(`.github/workflows/quality.yml`); a red gate blocks the release. A change to
a hot path is also benched against the previous build (`performance` skill).

## Guardrails for AI agents

`.claude/settings.json` wires hooks that keep every session on the standard:

- **SessionStart** prints the rules (`tools/hooks/session-start.mjs`).
- **PreToolUse, Edit/Write** refuses protected paths such as a `.env` file
  (`tools/hooks/pre-edit.mjs`).
- **PostToolUse, Edit/Write** runs the size, comment, naming and architecture
  rules on the edited file and hands any violation back to Claude
  (`tools/hooks/post-edit.mjs`).
- **Stop** re-checks every file edited in the session before handing back
  (`tools/hooks/stop-gate.mjs`). Files written through the shell are not
  seen: run `node tools/quality/check.mjs <paths>` on them.
- **PreToolUse, Bash `git commit`** reminds about the CHANGELOG
  (`tools/hooks/pre-commit-changelog.mjs`).

Never weaken a gate or a hook to get past it: fix the code. The
`tools/quality` and `tools/hooks` scripts are byte-identical to the
prepaChess repos'; only `tools/quality/config.mjs` is this repo's.

## Repo rules (apply to every change)

1. **Code stays in English** even when the user writes in French:
   identifiers, comments, commit messages.
2. **Never bypass git hooks** (`--no-verify`, `--no-gpg-sign`) unless
   explicitly asked.
3. **Never run `vsce publish`, never push to `master` to try something**:
   every push to `master` publishes to the Marketplace. The *Definition of
   done* is the verification; `npx vsce package` builds a local `.vsix`.
4. **Performance is the product.** No O(file size) work on the extension
   host's main thread, no whole-file buffer, typed arrays across workers
   (ADR 0009, `performance` skill).
5. **Update `CHANGELOG.md` `[Unreleased]`** for a user-visible change, one
   short bullet for a non-technical reader; none for internal work
   (`release-flow` skill).
6. **No manual version bump.** CI bumps the patch on every push to `master`;
   set a higher minor or major in `package.json` yourself for a bigger jump.
7. **Every visible word is translated**: through `vscode.l10n.t` on the host,
   through `src/protocol/webview-text.ts` for the webview, and in all six
   languages (en, fr, de, es, ja, zh-cn). `npm run check` fails on a missing
   one (ADR 0012, `i18n` skill).
8. **Every webview message is validated at the host boundary**
   (`WebviewRouter`), and errors reach the webview through
   `safeErrorMessage` only (`security` skill).
9. **No dash as punctuation in what the user reads**: catalogues, release
   notes, the README and strings in code use no em dash, no en dash outside a
   number range, no hyphen standing between spaces. `npm run check` fails on
   one (ADR 0008).
10. **Text fits in every language**: the editor's toolbar, bars and banners
    show their text whole in all six languages in a 640×360 editor. Fix the
    layout, not the gate; the layout suite checks it (ADR 0013, `testing`
    skill, *Layout cases*).
11. **The README's performance table follows the code**: a change to the
    hot path (the files `tools/bench/hot-path.mjs` lists: workers, file
    adapters, index, search and save rules, the use cases that open, read,
    search, save and replace, the bench) reruns `npm run bench:readme` and
    commits the new table with it. `npm run check` fails while the table
    names other code (ADR 0017, `performance` skill, *README bench*).

## When to consult a skill

| Topic | Skill |
|-------|-------|
| Layers, ports and adapters, where code lives | `architecture` |
| OOP and patterns, naming, 150 lines, comments, dead code, DRY/KISS | `code-quality` |
| What to test, fakes, the coverage gate, layout cases | `testing` |
| Adding or upgrading packages, toolchains, Dependabot | `dependencies` |
| Index, overlay, save strategies, workers, the host's use cases | `extension-host` |
| Virtual scroll, rendering, caret and selection, the webview's layers | `webview` |
| Hot paths, memory, throttling, the bench | `performance` |
| CSP, message validation, temporary files, security gates | `security` |
| CI, versioning, release notes | `release-flow` |
| Visible text, translations, adding a language | `i18n` |

## Layout shortcut

```
src/
├─ protocol/        Shared by host and webview: WebviewRequest, HostEvent,
│                   WebviewConfig, webview-text (the webview's English words),
│                   page-markup, escape-html, format-text
├─ domain/          Host rules, pure: index/ (SparseLineIndex, worker plan,
│                   index patch after a save), overlay/ (EditOverlay, virtual
│                   lines, range replacement), search/ (HitCounts, matcher,
│                   navigation, line replacement), save/ (byte edits),
│                   progress/ (throttling gates), errors/, language/
├─ application/     ports/, state/ (DocumentSession: one open file; its
│                   TaskQueue, FileGate, undo order), use-cases/ (one class
│                   per action: open, read, edit, search, replace, save,
│                   Save As, backup, revert), router/ (WebviewRouter: the
│                   validated boundary)
├─ adapters/        fs/ (line reader, in-place save, binary rewrite,
│                   clone, temporary files, safe rename, file identity),
│                   workers/ (the worker pool, its index, search and
│                   replace jobs and their engines), vscode/ (channel,
│                   dialogs, settings, translator, page, Go to Line)
├─ composition/     The real adapters, a document's use cases, the provider
├─ extension.ts     activate(): the custom editor, "Open With Maximus" and
│                   Go to Line (Ctrl+G, ADR 0021)
├─ webview/         The webview's own hexagon (`webview` skill): domain/,
│                   application/, adapters/, ui/ (+ ui/styles/), main.ts
└─ test/            i18n/ (catalogue, key, hard-coded text and dash gates),
                    layout/ (the layout suite's scene, detectors, CJK font),
                    bench/ (the README table's fingerprint gate)
l10n/               bundle.l10n.<language>.json (host and webview words)
package.nls*.json   The manifest's words (commands, settings)
media/              Build output (webview bundle, highlight.js) + icon.png
out/                Build output (extension.js, pool-worker.js)
tools/              build-host, build-webview, bundle-highlight, watch,
                    changelog helpers, sample generators, bench/,
                    cjk-metrics-font, quality/ + hooks/
docs/adr/           Architecture decision records
```

## How a huge file stays fast

Opening runs `OpenDocument`: worker threads (one per core, 16 MB files and
up, taken from a pool that keeps them 20 s between jobs, ADR 0016) scan
byte ranges for line feeds and the host keeps one offset every
`maximus.indexEveryNLines` lines. A read seeks to the nearest anchor and
scans at most that many lines. The webview asks for the lines around its
viewport (`requestLines`) and for the search hits on them
(`queryHitsRange`): the host keeps only a count of hits per index block
and a worker reads the hits again from the blocks asked for (ADR 0019).
Search workers get the anchors of their range in shared memory and count
line feeds only from the last one before a hit (ADR 0015). Edits live in
`EditOverlay` until a save: in place when every edited line keeps its byte
length, otherwise a binary rewrite that copies the untouched bytes into a
temporary file renamed over the original (a clone where the file system
can, rewritten from the first edit on: ADR 0018), then the index is
patched rather than rebuilt. Replace All runs in a worker that writes the new file and
returns its index. Every change to a document goes through its queue, and
an edit names the revision and the text it was made on (ADR 0014). ADR
0009 lists the invariants.

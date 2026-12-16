---
name: code-quality
description: Use when writing, refactoring or reviewing any code in Maximus: the engineering standard in practice (OOP and design patterns, naming, the 150-line limit, comments, dead code, DRY/KISS, strict typing, the quality gates). Trigger words: "refactor", "clean up", "split this file", "too long", "class", "interface", "design pattern", "DRY", "KISS", "dead code", "naming", "camelCase", "any type", "lint", "comment", "quality", "code review".
---

# Code quality: the engineering standard in practice

The rules are the *Engineering standard* table in `CLAUDE.md` (the prepaChess
standard); the reasons are in `docs/adr/`. This skill is how to meet them
here.

Gates: `npm run check` = `npm run typecheck` (host and webview tsconfigs) ·
`eslint . --max-warnings 0` · `node tools/quality/check.mjs` (size, comments,
file names, the dependency rule) · `knip` (dead code) · `vitest run
--coverage` (80/20 gate) · the layout suite. Hooks run the file-level rules on
every edit.

ESLint holds the rest at `error`: `naming-convention` (no `UPPER_CASE`
constant), `max-lines` 150 counting every line, `complexity` 15, `max-depth`
4, `max-params` 4 (a parameter object beyond), no `any`, no non-null `!`, no
`@ts-ignore`, `eqeqeq`, `no-console` except `warn` and `error`, and the
security rules (`security` skill).

## Objects and design patterns

| Problem | Pattern | Shape in this repo |
|---------|---------|--------------------|
| Reach the file system, workers, VS Code | **Port + Adapter** | `interface OverlayWriter` ← `class FsOverlayWriter` |
| One user action over several ports | **Use case** (a **Command** with `execute`) | `SaveDocument`, `ReplaceAll`, `RunSearch` |
| Dispatch untrusted messages | **Front Controller** over a handler map | `WebviewRouter` |
| Throttle progress | **Strategy** | `PermilleGate`, `IntervalGate` |
| Count hits without keeping them | **Value object** over a typed array | `HitCounts` |
| Undo and redo | **Command** + **Memento** | `EditRange` snapshots the overlay; `MaximusDocument.record` hands both to VS Code |
| Build the real adapters | **Factory** | `createHostPorts()` (`src/composition/host-ports.ts`) |
| One file's state | **Session** object | `DocumentSession` |

Rules for objects:

- **Constructor injection, typed as ports**; only the composition root
  instantiates adapters.
- **Composition over inheritance.**
- **One reason to change per class**; public methods are verb phrases;
  helpers stay `private`. A stateless rule is a small exported function
  (`navigateHits`, `patchSparseIndex`): KISS beats ceremony.

## Naming

- `camelCase`: variables, functions, methods, parameters, fields, module
  constants (`maxEditLength`, not `MAX_EDIT_LENGTH`).
- `PascalCase`: classes, interfaces, type aliases, enums.
- **Wire field names keep their spelling**: the protocol's fields
  (`requestId`, `totalLines`, `HFV_CONFIG`) are the contract between the
  host and the webview.
- Booleans read as predicates (`isDirty`, `canWriteInPlace`).
- File names: `PascalCase.ts` (class or type module), `kebab-case.ts`
  otherwise; `.mjs`, `.js`, `.css` in kebab-case.

## 150 lines per file

Physical lines, tests included. A long file is two responsibilities wearing
one name: split by responsibility, never by cutting a function in half.

## Comments

Names carry the *what*. A comment is allowed only for a *why* a reader could
not guess (Windows keeps a renamed file locked while a descriptor is open, a
terminated worker exits with code 1): one or two lines, next to the code. No
banners, no JSDoc that repeats the signature, no commented-out code. The gate
fails a file over 20 % comment lines.

## Dead code

`knip` (unused files, exports, dependencies), `noUnusedLocals`,
`noUnusedParameters` and `no-unused-vars` keep it at zero. Code only tests
use is dead production code. An intentionally unused parameter starts with
`_`. `knip.json` marks the production entries (`!`): the extension, the two
workers, the webview, the tools.

## DRY and KISS

- One source of truth: the protocol types, the webview words, the escaping
  and the formatting live once, in `src/protocol/`.
- Abstract on the third real duplication, not the first.
- No speculative options, no compatibility shims, no fallbacks for
  impossible states.

## Refactoring without regressions

1. The unit tests stay green and unchanged; a test that must change means
   behaviour changed: stop and confirm it is intended.
2. Behaviour the tests do not reach (workers, files, the DOM) is checked
   against the previous build: same messages for the same inputs, and the
   bench (`performance` skill).
3. Say what was not verified, and ask for a manual pass in VS Code.

## Definition of done

`npm run check` is green; the docs describing what changed (`CLAUDE.md`,
skills, an ADR when a rule or the architecture moved) change in the same
commit; a user-visible change has its CHANGELOG bullet, a refactor none.

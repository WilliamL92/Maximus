# 0003: Size, naming, comment and dead-code gates

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0003 of the prepaChess repos

## Context

Rules that are not checked are not rules, and code written with AI help needs
a gate it cannot talk its way past. The old sources held files of 950 and
2,000 lines.

## Decision

`tools/quality/` (Node, no dependency) is byte-identical to the prepaChess
repos' copy; only `tools/quality/config.mjs` is this repo's. It checks:

| Rule | Limit |
|------|-------|
| Size | at most 150 lines per hand-written source file, tests included |
| Comments | at most 20 % comment lines in a file of 25 lines or more; no commented-out code |
| File names | `PascalCase.ts` for a class or type module, `kebab-case.ts` otherwise; `.mjs`, `.js` and `.css` files in kebab-case |
| Architecture | the dependency rule of ADR 0001 |

ESLint (`eslint.config.mjs`) enforces identifier naming (`camelCase` values,
`PascalCase` types), complexity 15, depth 4, four parameters, strict
TypeScript (no `any`, no non-null assertion, no `@ts-ignore`) and the
security rules of ADR 0005. `knip` finds unused files, exports and
dependencies; `noUnusedLocals` and `noUnusedParameters` the rest.
`npm run check` runs them all.

## Consequences

- Splitting by responsibility is routine; a long file fails the gate.
- Knowledge that lived in header comments moved to skills, ADRs and names.
- A false positive is fixed in the rule, in every repo that shares it, never
  silenced in the code.

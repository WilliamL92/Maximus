# 0006: Latest stable versions, with justified deviations

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0006 of the prepaChess repos

## Context

The release workflow ran Node 20 after its end of life, actions two majors
behind, and the toolchain had no update policy.

## Decision

- Toolchains (Node, TypeScript) and packages are kept on their **latest
  stable release**; Dependabot opens grouped weekly upgrades for npm and for
  GitHub Actions.
- An upgrade lands when `npm run check` is green.
- A deviation is allowed only with a row in the `dependencies` skill: what
  holds it and when to retry. `@types/vscode` is one by design: it follows
  `engines.vscode`, the oldest VS Code the extension supports.
- GitHub Actions: first-party by major tag, third-party pinned to a commit
  SHA.

## Consequences

- Small, frequent upgrades instead of rare migrations.
- Raising `engines.vscode` is a product decision (it drops users on older
  editors), taken on its own, never as a side effect of an upgrade.

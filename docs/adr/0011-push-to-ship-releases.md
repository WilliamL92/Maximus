# 0011: Push-to-ship releases

- Status: Accepted (2026-12-09)
- Scope: this repo; the release model of the prepaChess repos

## Context

The old workflow published when `package.json` held a version without a tag:
a push that forgot the bump shipped nothing, nothing ran before publishing,
and the release notes were the commit list.

## Decision

Every push to `master` ships (`.github/workflows/release.yml`):

1. `quality` (ADR 0003, 0004, 0005): nothing ships on a red gate.
2. `version`: when `v<version>` was already released, bump the patch; promote
   `CHANGELOG.md` `[Unreleased]` into a dated section; commit both back to
   `master` with `[skip ci]`.
3. `publish`: package that commit, publish it to the Marketplace with the
   `VSCE_PAT` secret, then tag it and create the GitHub Release with the
   `.vsix` and every changelog section since the previous release.

Nobody bumps the patch by hand; a minor or major jump is set in
`package.json`. Nobody runs `vsce publish`, and nobody pushes to `master` to
try something: work goes on branches, and `npm run check` is the
verification.

## Consequences

- Every merge into `master` reaches users within minutes; `master` must stay
  releasable.
- `[Unreleased]` is the release note users read on the Marketplace: short,
  non-technical bullets (`release-flow` skill).
- The workflow pushes the version commit to `master` with its own token: a
  branch protection on `master` must let it.

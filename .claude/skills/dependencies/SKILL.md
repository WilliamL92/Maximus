---
name: dependencies
description: Use when adding, upgrading, pinning or removing a package, a toolchain (Node, TypeScript) or a GitHub Action, or when Dependabot, npm outdated or an audit reports something. Trigger words: "upgrade", "update", "bump", "version", "outdated", "dependency", "package", "npm install", "Dependabot", "pin", "latest", "deprecated", "engines.vscode", "@types/vscode".
---

# Dependencies: latest stable, on purpose

Decision record: `docs/adr/0006-latest-versions-policy.md`. Every toolchain
and package is on its latest stable release. A lag is allowed only with a
row in *Current deviations* below.

The extension ships **no runtime dependency**: the host bundle and the
workers are self-contained (ADR 0010), the webview carries its own
highlight.js bundle. Everything in `package.json` is a dev dependency, and it
stays that way unless a feature truly needs a runtime package.

## Adding a dependency

1. Can Node, the VS Code API, an existing dependency or ten lines of code do
   it? (`knip` fails on an unused dependency.)
2. Check it is maintained, licensed compatibly and free of advisories
   (`npm audit`).
3. Add it with a caret range on its latest version, commit the lockfile, and
   import it only from the layer allowed to (`architecture` skill).

## Upgrading

- **Dependabot** (`.github/dependabot.yml`) opens grouped weekly upgrades for
  npm and GitHub Actions.
- **Done means** `npm run check` is green and `npx vsce package` packs.
- **Vitest moves as one**: `vitest`, `@vitest/coverage-v8` and
  `@vitest/browser-playwright` go to the same version in the same commit.
- **Playwright picks the layout suite's Chromium**: after raising
  `playwright`, run `npx playwright install chromium`.
- **highlight.js draws the lines**: after raising it, open a few files of
  different languages in the Extension Development Host (F5) and compare the
  colours; `tools/bundle-highlight.mjs` lists the languages bundled.
- **esbuild** builds both bundles: after raising it, run `npm run compile`
  and the bench (`performance` skill).
- **GitHub Actions**: first-party `actions/*` by major tag; third-party ones
  pinned to a commit SHA with a `# vX.Y.Z` comment. Binaries downloaded by a
  workflow (gitleaks) are pinned by version and SHA-256.

## This machine

npm and npx network calls need `NODE_OPTIONS=--use-system-ca` (an antivirus
intercepts TLS; the variable does not persist between shells). Never disable
certificate verification.

## Current deviations

A package held here also gets an `ignore` in `.github/dependabot.yml`:
otherwise Dependabot keeps opening the upgrade, and its pull request fails
the gate.

| Package | Held at | Why | Retry when |
|---------|---------|-----|------------|
| `@types/vscode` | `1.85.0`, the `engines.vscode` floor | `vsce` refuses a package whose `@types/vscode` is newer than `engines.vscode`; the extension supports VS Code 1.85 and later. Ignored by Dependabot. | `engines.vscode` is raised (a product decision: it drops older editors) |
| `typescript` | 6.0.x (`~6.0.3`) | typescript-eslint 8.x supports `<6.1.0`: with a newer typescript, `npm ci` fails (ERESOLVE). Ignored by Dependabot from 6.1.0 on. | typescript-eslint supports the next TypeScript: raise both in one commit and drop the ignore |
| esbuild target | `node18` (host), `es2020` (webview) | VS Code 1.85 runs Node 18 and an Electron of the same age | `engines.vscode` is raised |

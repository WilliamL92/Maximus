---
name: release-flow
description: Use when working on CI, the extension's version (package.json), the Marketplace release, the CHANGELOG.md release notes, or anything in .github/workflows/ and the changelog tools. Trigger words: "release", "publish", "Marketplace", "vsce", "vsix", "CI", "workflow", "version", "tag", "master", "CHANGELOG", "release notes", "VSCE_PAT".
---

# Release flow: push to ship

Decision record: `docs/adr/0011-push-to-ship-releases.md`.

## Every push to `master` publishes

`.github/workflows/release.yml`:

1. **`quality`** (reusable `quality.yml`): `npm run check`, a test package,
   `npm audit --audit-level=high`, gitleaks. Nothing ships on a red gate.
2. **`version`**: reads `package.json` and stops unless the version is plain
   numbers (`x.y.z`: it ends up in tags, file names and commands); when
   `v<version>` is already released, bumps the patch (`npm version
   --no-git-tag-version`, which keeps `package-lock.json` in step). Values
   reach a script through the environment, never pasted into its text. Promotes `CHANGELOG.md` `[Unreleased]` into
   `## [<version>] - <date>` (`tools/promote-changelog.mjs`), commits both
   back to `master` as `chore: release <version> [skip ci]`, and gathers
   every changelog section since the previous release
   (`tools/extract-changelog.mjs --since <previous>`).
3. **`publish`**: checks out that commit, `npm ci`, `vsce package`
   (`vscode:prepublish` runs `npm run compile`), `vsce publish` with
   `VSCE_PAT`, then `gh release create v<version>` with the `.vsix` and the
   notes.

`quality.yml` also runs on pull requests and branch pushes. Work happens on
branches; merging into `master` ships.

The README is the Marketplace page, so its *Performance* table ships with
every release: a branch that changes the hot path carries a fresh table
(`npm run bench:readme`, ADR 0017), or `npm run check`, and with it the
release, fails. CI cannot measure it (no 10 GB files, no steady machine):
it only checks that the table names the code (`performance` skill,
*README bench*).

## Never

- `vsce publish` from a machine, or a push to `master` to "try" something.
- A hand bump of the patch. A minor or major jump is set in `package.json`
  in the commit that justifies it; CI releases that version as set.
- Editing a released `## [x.y.z]` section or a tag by hand.

## Building a package locally

```bash
npm run compile                      # typecheck + host and webview bundles
npx vsce package                     # maximus-<version>.vsix, nothing published
code --install-extension maximus-<version>.vsix --force
```

Reload the window after installing: VS Code keeps the old webview until
then.

## The CHANGELOG

`CHANGELOG.md` (Keep a Changelog) is the release note: the Marketplace shows
it in the extension's *Changelog* tab and the GitHub Release carries the new
sections. `## [Unreleased]` holds only what the next push ships; CI empties
it.

## How to write a bullet (read this every time)

Readers are developers using the extension, not developers of it: they want
to know what changed for them.

**Do:**

- Talk about what the user sees or can now do.
- Bold headline, then one or two short sentences.
- Plain words; no dash as punctuation (no em dash, no spaced en dash or
  hyphen): a comma, a colon or a second sentence. A test fails on one
  (ADR 0008).

**Don't:**

- Name files, functions, libraries, commands or internal concepts
  (`EditOverlay`, `pwrite`, worker threads, refactor, IPC).
- List what nobody using the extension would notice: refactors, CI, tests,
  dependency bumps. No bullet at all for those.

| Don't write | Do write |
|-------------|----------|
| Close the reader before `safeRename` on Windows | **Replace All works on Windows.** It used to fail with a permission error. |
| Backpressure in the Replace All write stream | **Replace All and Save As handle very large files.** They no longer run out of memory. |
| Migrated the webview to TypeScript | *(no bullet: invisible to users)* |
| Added `l10n` bundles | **Maximus speaks your language.** It follows VS Code's display language: English, French, German, Spanish, Japanese or Chinese. |

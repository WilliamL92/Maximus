# 0008: Plain punctuation in what the user reads

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0008 of the prepaChess apps

## Context

The prepaChess owner read em dashes, spaced en dashes and lone hyphens as
machine-written, had them rewritten in six languages and asked for a guard.
Maximus adopts the rule with the rest of the standard: its webview said
"Replace in progress — editing temporarily disabled…", "Saved — 2048.0 MB"
and "Go to line (1 - …)", and its README listed features as
"**Smart save** — If your edits…".

## Decision

Text the user reads uses no dash as punctuation: no em dash (U+2014), no
horizontal bar (U+2015), no en dash (U+2013) except between two numbers, no
hyphen standing alone between spaces. A comma, a colon, parentheses or a new
sentence say the same. It covers every catalogue (`l10n/`,
`package.nls*.json`), the release notes (`CHANGELOG.md`, shown on the
Marketplace), the README (the Marketplace page) and the text the sources
write themselves.

Enforced by tests in `npm run check` (`src/test/i18n/`), on the same list of
dashes as the prepaChess apps (`src/test/i18n/dashes.ts`): change one, change
all. The rule is printed at every session start and written in `CLAUDE.md`
and the `i18n` and `release-flow` skills.

## Consequences

- A dash slipped into a message fails the check with its key, or with its
  file and line.
- Code comments, docs and skills are not shown to users and keep their
  punctuation.
- Five English texts of the webview changed, meaning kept: the status after
  opening ("big.log (2048.0 MB)"), after a save and after a Replace All
  ("Saved (2048.0 MB)"), the Replace All lock banner ("Replace in progress:
  editing is disabled until it ends…") and the go-to-line placeholder
  ("Go to line (1 to 40,000,000)"). The README's feature list reads
  "**Smart save.** If your edits…".

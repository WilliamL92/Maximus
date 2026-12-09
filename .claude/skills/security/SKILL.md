---
name: security
description: Use when touching the webview page, its content security policy, a webview message, error messages, temporary files, the rename after a save, rendering of file content, a regex from the user, the release secrets, or when a security gate (npm audit, gitleaks, ESLint) fails. Trigger words: "security", "CSP", "nonce", "XSS", "innerHTML", "escape", "validate", "message", "postMessage", "error message", "stack trace", "tmp", "temporary file", "symlink", "audit", "gitleaks", "secret", "VSCE_PAT".
---

# Security: what is untrusted, and the invariants

Decision record: `docs/adr/0005-security-gates.md`. Maximus opens any file
the user points it at, renders its content in a webview, and takes input
from that webview. Three things are untrusted: **the file's content**, **the
webview's messages** (a compromised page could send anything) and **the
user's regex** (it can be pathological).

## The webview page (`src/adapters/vscode/page-html.ts`)

- **CSP**: `default-src 'none'; style-src <cspSource> 'unsafe-inline';
  script-src 'nonce-<nonce>'; font-src <cspSource>;`. No `'unsafe-eval'`, no
  remote origin.
- **The nonce** is `crypto.randomBytes(24)` in base64, fresh per page.
  Never `Math.random()`.
- **`localResourceRoots`** is `media/` only; scripts are enabled, nothing
  else is opened up.
- **Every interpolated value is coerced**: numbers through `Number` and
  bounds (`bufferLines` clamped to 0..10,000), strings through `escapeHtml`
  (the file name, every word of `page-markup.ts`), the page config through
  `JSON.stringify` with `<` escaped so a word cannot close the script.

## Rendering the file

Lines are file content: they are escaped (`escapeHtml`) or highlighted by
highlight.js, whose output is escaped HTML, before they reach the DOM. The
line renderer is the one place allowed to set `innerHTML`, with a justified
`eslint-disable-next-line`; status and labels use `textContent`. A new
renderer must escape its source the same way.

## Messages from the webview (`src/application/router/`)

`WebviewRouter.dispatch` is the boundary: a message that is not an object
with a known string `type`, or whose fields fail `parse-request.ts`, is
dropped (or answered with the protocol's refusal, such as `replaceCancelled`).
Integers through `Number.isInteger`, lines below the line count (or 2^30
while it is small), windows of at most 2^20 lines, edits of at most 8 MiB,
queries and replacements of at most 64 KiB. Validation runs once per
message, never in a per-line loop. A new message gets its parser and its
router test before it gets a handler.

## Errors sent to the webview

Through `describeError` / `safeErrorMessage` only: the first line of the
message, at most 500 characters, never a stack. Our own errors
(`InvalidRegexError`) are translated; a system message stays as the system
wrote it.

## Temporary files and renames (`src/adapters/fs/`)

- Name: `<file>.maximus-tmp-<timestamp>-<16 hex from crypto>`
  (`temp-path.ts`), opened with `'wx'` (`O_EXCL`): a planted file or
  symlink makes the save fail instead of being followed.
- Removed on every error path; `FsTempSweeper` removes what an interrupted
  save left when the file is opened again.
- The reader is closed before the rename (Windows refuses to replace an open
  file), and `safeRename` retries `EPERM`, `EBUSY` and `EACCES` with a short
  backoff (an antivirus or the indexer holding the file).

## The user's regex

It is compiled once on the host to reject an invalid one early
(`workerRegex`), then in each worker. A catastrophic pattern only burns the
workers: cancelling the search terminates them, and the host stays
responsive.

## The release secrets

`VSCE_PAT` (Azure DevOps, scope Marketplace > Manage) is a repo secret, read
only by the publish step's environment. Checkouts that do not push use
`persist-credentials: false`. Never print it, never paste it into a file or a
command line.

## Automated security gates

| Gate | Where | Blocks on |
|------|-------|-----------|
| ESLint | `npm run check` | `eval`, `new Function`, implied eval, `javascript:` URLs, `innerHTML` / `outerHTML` assignment, `insertAdjacentHTML`, `document.write` |
| `npm audit --audit-level=high` | `quality.yml` | high and critical advisories |
| gitleaks 8.30.1 (pinned, SHA-256 checked) | `quality.yml` | a secret in the tree or in the pushed commits |

Triage: fix by upgrading (`dependencies` skill). An exception is written
here with its reason and the condition that lifts it.

| Advisory | Severity | Why it does not block | Lifted when |
|----------|----------|-----------------------|-------------|
| `minimatch` through `@vscode/vsce` | moderate | a dev dependency of packaging; nothing of it ships in the extension | `@vscode/vsce` takes a fixed `minimatch` |

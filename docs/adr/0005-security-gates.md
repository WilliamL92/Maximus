# 0005: Blocking security gates in CI

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0005 of the prepaChess repos

## Context

Maximus opens any file the user points it at and shows its content in a
webview, and every push to `master` publishes to the Marketplace (ADR 0011).
Nothing stopped a regression in the webview's content security policy, an
unvalidated message or a newly published advisory in a dependency.

## Decision

The `quality` workflow runs on every pull request and branch push, and the
release depends on it. It blocks on:

- **Dependency advisories** of high or critical severity (`npm audit
  --audit-level=high`). An exception needs its justification and lifting
  condition next to it, in the `security` skill.
- **Secrets** committed to git (`gitleaks`, pinned and checksum-verified).
- **Dangerous code patterns**, in ESLint: `eval`, `new Function`, implied
  eval, `innerHTML`, `outerHTML`, `insertAdjacentHTML` and
  `document.write`. The one place that renders HTML (escaped, highlighted
  lines) carries a justified exception.
- **The security invariants** of the `security` skill, covered by tests:
  every webview message validated at the router, errors through
  `safeErrorMessage`, the CSP nonce from `crypto.randomBytes`, temporary
  files created exclusively and removed on failure.

## Consequences

- A new advisory can block a release until it is fixed or justified; the fix
  is usually an upgrade (ADR 0006).
- The `security` skill is the reference for triaging a red gate.

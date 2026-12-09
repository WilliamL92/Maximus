# 0007: Claude Code hooks as guardrails

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0007 of the prepaChess repos

## Context

Most changes to this repo are written by AI agents across many sessions. An
agent may not load the right skill, forget a rule late in a long task, or
"verify" a change by pushing to `master`, which publishes it.

## Decision

`.claude/settings.json` wires the hooks of `tools/hooks/` (byte-identical to
the prepaChess repos' copy) on top of `tools/quality/`:

| Hook | Script | Effect |
|------|--------|--------|
| SessionStart | `session-start.mjs` | prints the standard and this repo's rules |
| PreToolUse, Edit/Write | `pre-edit.mjs` | refuses protected paths (secret files) |
| PostToolUse, Edit/Write | `post-edit.mjs` | runs the file-level gates on the edited file; a violation goes back to Claude |
| Stop | `stop-gate.mjs` | re-checks every file the session edited before Claude hands back |
| PreToolUse, Bash | `pre-commit-changelog.mjs` | reminds about the CHANGELOG on `git commit` |

`AGENTS.md` and `.github/copilot-instructions.md` point other agents to the
same rules. CI runs the same gates, so a session without hooks cannot ship
non-compliant code either.

## Consequences

- Violations are fixed when they are written.
- Hooks stay fast (no network, no compiler); heavy checks belong to
  `npm run check` and CI.
- Disabling a hook to get past it breaches the standard.

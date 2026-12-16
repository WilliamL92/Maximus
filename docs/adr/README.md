# Architecture Decision Records

Why the code is the way it is. One file per decision, numbered, never
rewritten: when a decision changes, a new ADR supersedes it and both link to
each other. Numbers 0001 to 0008 and 0013 are the decisions of the
prepaChess engineering standard, with the same numbers; 0009 to 0012 and
0014 to 0021 are this repo's own.

| # | Decision | Status |
|---|----------|--------|
| [0001](0001-hexagonal-architecture.md) | Hexagonal architecture (ports and adapters) | Accepted 2026-12-09 |
| [0002](0002-object-oriented-core-and-patterns.md) | Object-oriented core and named design patterns | Accepted 2026-12-09 |
| [0003](0003-engineering-gates.md) | Size, naming, comment and dead-code gates | Accepted 2026-12-09 |
| [0004](0004-testing-80-20.md) | 80/20 testing and the coverage gate | Accepted 2026-12-09 |
| [0005](0005-security-gates.md) | Blocking security gates in CI | Accepted 2026-12-09 |
| [0006](0006-latest-versions-policy.md) | Latest stable versions, with justified deviations | Accepted 2026-12-09 |
| [0007](0007-ai-agent-guardrails.md) | Claude Code hooks as guardrails | Accepted 2026-12-09 |
| [0008](0008-plain-punctuation.md) | Plain punctuation in what the user reads | Accepted 2026-12-09 |
| [0009](0009-performance-invariants.md) | Performance invariants for huge files | Accepted 2026-12-09 |
| [0010](0010-bundled-host-and-workers.md) | Bundled extension host and workers | Accepted 2026-12-09 |
| [0011](0011-push-to-ship-releases.md) | Push-to-ship releases | Accepted 2026-12-09 |
| [0012](0012-six-languages-through-vscode-l10n.md) | Six languages through vscode.l10n | Accepted 2026-12-09 |
| [0013](0013-text-fits-in-every-language.md) | Text fits in every language | Accepted 2026-12-09 |
| [0014](0014-edits-and-saves-that-never-land-on-the-wrong-text.md) | Edits and saves that never land on the wrong text | Accepted 2026-12-10 |
| [0015](0015-search-workers-number-lines-from-shared-anchors.md) | Search workers number lines from shared index anchors | Accepted 2026-12-11 |
| [0016](0016-workers-come-from-a-pool.md) | Workers come from a pool, and stop when asked | Accepted 2026-12-11 |
| [0017](0017-the-readme-shows-measured-speed.md) | The README shows measured speed, measured again with the code | Accepted 2026-12-11 |
| [0018](0018-a-rewrite-clones-the-file-where-it-can.md) | A rewrite clones the file where the file system can | Accepted 2026-12-11 |
| [0019](0019-search-counts-hits-and-reads-them-again.md) | A search counts its hits and reads them again where they are needed | Accepted 2026-12-16 |
| [0020](0020-progress-bars-move-at-each-tenth-of-a-percent.md) | Progress bars move at each 0.1 % of the work done | Accepted 2026-12-16 |
| [0021](0021-ctrl-g-opens-the-editors-own-go-to-line.md) | Ctrl+G opens the editor's own Go to Line | Accepted 2026-12-16 |

## Writing one

Add one when a change alters the engineering standard, a layer boundary, the
host and webview protocol, a performance invariant or a security trust root.
Copy this skeleton into `NNNN-short-title.md` and add its row above:

```markdown
# NNNN: Title

- Status: Proposed | Accepted (YYYY-MM-DD) | Superseded by NNNN
- Scope: this repo

## Context
What forces the decision: facts, constraints, the problem.

## Decision
What we do, stated so a reviewer can check code against it.

## Consequences
What gets easier, what gets harder, what must now be kept true.
```

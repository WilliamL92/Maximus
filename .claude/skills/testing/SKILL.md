---
name: testing
description: Use when writing or changing tests, deciding what deserves a test, adding a fake, or when the coverage gate fails: the 80/20 testing policy. Trigger words: "test", "vitest", "coverage", "80/20", "mock", "fake", "stub", "fixture", "regression", "flaky".
---

# Testing: the 80/20 policy

Decision record: `docs/adr/0004-testing-80-20.md`. The smallest suite that
catches the bugs that matter: the tests on the critical paths, by behaviour.

## Critical paths, always covered

1. **Virtual line arithmetic**: `virtualToOrig`, `applyToVirtualRange`,
   `replaceVirtualRange` with patches, deletions and insertions together.
2. **Saving**: the choice between in place, shift and rebuild
   (`SaveDocument`), `patchSparseIndex`, `keepsLineFeeds`, and a failed save
   keeping the edits and the file readable.
3. **Undo and redo**: `EditLine` and `EditRange` put back exactly the text
   shown before.
4. **Message validation**: every field bound of `parse-request.ts`, and the
   router dropping or refusing a bad message.
5. **Search**: matchers (literal, whole word, regex, invalid regex),
   replacement templates (`$&`, `$1`, `$<name>`, `$$`), hit storage and
   navigation, a cancelled search posting nothing.
6. **Replace All**: refused with unsaved edits, the reader closed before the
   rename, a failure reported and the file reopened.
7. **The webview's arithmetic**: the compressed scroll mapping, caret and
   selection moves, the line cache window (`webview` skill).

## The gate

`vitest run --coverage` (in `npm run check`) enforces, on `src/domain`,
`src/application`, `src/webview/domain` and `src/webview/application`: **80 %
statements, lines and functions, 70 % branches**. Ports are left out (they
declare interfaces). Adapters and the DOM are checked by contract tests, the
bench (`performance` skill) and a pass in VS Code.

## How to write one

- **Through the public surface**: a domain function, a use case's
  `execute`, `WebviewRouter.dispatch`.
- **One behaviour per `it`**, named as a sentence ("refuses while edits are
  unsaved").
- **Fakes, not mocks**: `src/application/__tests__/fakes.ts` has
  `openSession(lines)` (a session over an in-memory file, its posted events
  recorded), `RecordedHistory` and a `translator` that fills `{0}` like
  `vscode.l10n.t`; `routed-session.ts` puts a session behind a
  real router with recording ports.
- **Deterministic**: inject the `Clock`, use `vi.useFakeTimers()` for the
  handshake timeout, never sleep.
- Tests live in a `__tests__` folder next to the code, at most 150 lines a
  file like any source.


# 0013: Text fits in every language

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0013 of the prepaChess apps

## Context

A translation often runs 30 % longer than the English, a Japanese or Chinese
label breaks differently, and an editor can be narrow: side by side groups,
a laptop screen, a panel next to it. The editor's toolbar, search bar,
go-to-line bar and Replace All banner were only ever seen in English.

## Decision

No text the extension writes may overflow its box, be clipped or end in an
ellipsis, in any of the six languages, in an editor of 640×360 pixels. Only
content from the file may be cut. A failure is fixed in the layout (wrap,
stack, scroll); a translation is shortened only where no layout can hold it,
in that language only.

Enforced by the `layout` project of `npm run check`: each bar is shown in
each state that has its own text, once per language, in a real headless
Chromium (Playwright) at 640×360, with the webview's own CSS and controllers,
the VS Code theme variables it reads, the editor font set to Courier New
(Liberation Mono, with the same metrics, on Linux), about as wide as the
widest default editor font, and a CJK metrics font for Japanese and Chinese.
The detector fails on a visible text cut by an ancestor that clips, spilling
out of its box or past the window, and on a placeholder wider than its
field; a case whose words are not on screen fails too.

## Consequences

- A new bar, banner or state needs its layout case, and a new string is
  measured in six languages the first time the suite runs.
- CI installs Chromium (`npx playwright install --with-deps chromium`).
- The first run found every bar whole in the six languages. It also found
  the first twenty lines of a file over about 1.6 million lines drawn above
  the top of the editor when it opens, a fault older than the suite, fixed
  in its own commit.

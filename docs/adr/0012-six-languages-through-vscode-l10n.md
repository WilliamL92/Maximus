# 0012: Six languages through vscode.l10n

- Status: Accepted (2026-12-09)
- Scope: this repo; the languages of the prepaChess apps

## Context

Maximus spoke English only. The owner's apps ship in English, French,
German, Spanish, Japanese and Simplified Chinese, and the standard requires
every visible word in all six.

## Decision

- **Languages**: `en` (the source), `fr`, `de`, `es`, `ja`, `zh-cn`; VS Code's
  display language picks one, English otherwise.
- **Host**: every message goes through `vscode.l10n.t`, behind the
  `Translator` port. Catalogues are `l10n/bundle.l10n.<language>.json`, keyed
  by the English text; `l10n/bundle.l10n.json` lists the English keys.
- **Manifest**: command titles and settings use `%key%`, translated by
  `package.nls.json` and `package.nls.<language>.json`.
- **Webview**: it loads no catalogue. Its English words live in
  `src/protocol/webview-text.ts`; the host translates each one when it builds
  the page and sends the result in the page config, and the page markup is
  written in the same words.
- **Gates** (`npm run check`, `i18n` skill): every key in every language,
  the same placeholders, no empty message, French typography, no dash as
  punctuation (ADR 0008), and no visible text that bypasses the catalogues.

## Consequences

- A new language is one bundle and one `package.nls` file.
- Translating costs one lookup per word when a page opens, nothing per line.
- The webview's English stays usable on its own (its fallback), so a missing
  translation shows English, never a key.

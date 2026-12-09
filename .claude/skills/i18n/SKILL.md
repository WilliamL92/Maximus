---
name: i18n
description: Use when adding or changing any text the user sees (a message box, an undo label, a webview label, a setting's description, the command title), translating, or adding a language. Trigger words: "translate", "translation", "i18n", "l10n", "language", "locale", "langue", "traduction", "vscode.l10n", "webview-text", "package.nls", "French", "German", "Spanish", "Japanese", "Chinese", "text too long", "dépasse", "overflow".
---

# i18n: every visible word goes through the catalogues

Maximus speaks **English, French, German, Spanish, Japanese and Simplified
Chinese** and follows VS Code's display language, English otherwise. The
decision is ADR 0012; the punctuation rule ADR 0008; text that fits ADR 0013.

## Where the words live

| Words | English source | Translations |
|---|---|---|
| Host messages: message boxes, undo labels, errors posted to the webview | `vscode.l10n.t("…")`, or `translator.t("…")` behind the `Translator` port | `l10n/bundle.l10n.<language>.json` |
| The webview's words | `src/protocol/webview-text.ts` | the same bundles |
| The manifest: description, command title, settings | `%key%` in `package.json`, English in `package.nls.json` | `package.nls.<language>.json` |

A bundle is keyed by the English text itself, which is how `vscode.l10n.t`
looks a message up; `l10n/bundle.l10n.json` maps each key to itself. The
bundles are sorted by key.

**How the webview gets its words.** It loads no catalogue. When the host
builds the page (`MaximusEditorProvider.resolveCustomEditor`), it translates
every value of `webviewText` with `vscode.l10n.t` (`translateWebviewText`),
writes the page markup in those words (`pageBody`), puts the table in
`window.HFV_CONFIG.text` (JSON, `<` escaped) and sets `<html lang>`. The
webview spreads the table over its English one (`main.ts`), so a gap shows
English, never a key. `{0}`, `{1}` are filled in the webview by `formatText`:
`vscode.l10n.t` called without arguments leaves them as they are.

## Using it

- **Host, adapters and composition**: `vscode.l10n.t("Open failed: {0}", detail)`.
- **Host, application**: `context.translator.t(...)`, so use cases run in
  tests without VS Code.
- **Webview**: `text.<key>` from the context, `formatText(text.found,
  count.toLocaleString())`. Never a literal in `textContent`, `title`,
  `placeholder` or `aria-label`.
- **Numbers** go through `toLocaleString()`: the webview's Chromium follows
  VS Code's display language.
- **Not translated**: the file's content and name, "Maximus", the detail of
  an OS error (`EACCES: permission denied…`, through `safeErrorMessage`); the
  sentence around it is.
- **Key names** read as VS Code prints them: `Strg`, `Umschalt`, `Eingabe` in
  German, `Maj`, `Entrée`, `Échap` in French, `Mayús`, `Entrar` in Spanish,
  the English names in Japanese and Chinese.

## Adding or changing a word

1. Write the English in the code: `t("Saved {0} lines", n)` on the host, or a
   new key of `webviewText` for the webview.
2. Add the English text as a key to `l10n/bundle.l10n.json` (mapped to
   itself) and translate it in the five other bundles. Never paste English
   into another language.
3. Changing an English text changes its key: edit all six bundles, or the
   gate reports the old key as unused and the new one as missing.
4. A setting or command: a `%key%` in `package.json` and the key in all six
   `package.nls` files.
5. `npm run check`; a new bar or state also gets its layout case.

## Adding a language

1. Copy `l10n/bundle.l10n.fr.json` to `l10n/bundle.l10n.<id>.json` and
   `package.nls.fr.json` to `package.nls.<id>.json`, with VS Code's language
   id (`it`, `ko`, `pt-br`, `zh-tw`…), and translate every value.
2. Add the id to `languages` in `src/test/i18n/catalogue-files.ts` and the
   bundle to `src/test/layout/scene.ts`.
3. `npm run check`, then a line in the README's feature list and a CHANGELOG
   bullet.

## The gates (`src/test/i18n/`, run by `npm run check`)

- `catalogues.test.ts`, per language, for the bundles and for `package.nls`:
  the English keys exactly, the same placeholders, no empty message, nothing
  left in English (key names aside), no dash as punctuation, French
  typography; and every `%key%` of the manifest has its English text.
- `catalogue-keys.test.ts`: every literal `t("…")` of `src/` and every value of
  `webviewText` is a key of the English bundle; no key is unused.
- `hard-coded-text.test.ts`: no word typed straight into `textContent`,
  `innerText`, `placeholder`, `title`, `ariaLabel`, a `title`, `placeholder`,
  `aria-label` or `alt` attribute, or a `show*Message` call.
- `written-text.test.ts`: no dash as punctuation in the strings of `src/`, in
  `CHANGELOG.md` and in `README.md`. The list is `dashes.ts`, the same as the
  prepaChess apps': change one, change all.

**Punctuation.** No em dash, no horizontal bar, no en dash outside a number
range, no hyphen between spaces: write a comma, a colon, parentheses or a new
sentence. French puts a no-break space (U+00A0) before `:` and `;` and inside
`« »`, a narrow one (U+202F) before `?`, `!` and `%`.

## Text that fits

A translation often runs 30 % longer than the English and Japanese or Chinese
breaks differently, while an editor can be 640×360. The layout suite
(`npm run test:layout`, the last step of `npm run check`) shows every bar in
every state with its own text, in the six languages, in a real Chromium at
that size, and fails on a word cut, spilling or truncated (`testing` skill,
*Layout cases*). Fix the layout first (wrap, stack); shorten a translation
only where no layout holds it, in that language only. Japanese and Chinese
measure with `src/test/layout/cjk-metrics.ttf`, written by
`npm run fonts:cjk-metrics` (`tools/cjk-metrics-font.mjs`, the prepaChess
apps' tool).

## Glossary

| English | Français | Deutsch | Español | 日本語 | 简体中文 |
|---|---|---|---|---|---|
| Save / Saved | Enregistrer / Enregistré | Speichern / Gespeichert | Guardar / Guardado | 保存 / 保存しました | 保存 / 已保存 |
| Search | Rechercher, recherche | Suchen, Suche | Buscar, búsqueda | 検索 | 搜索 |
| Replace All / replacement | Tout remplacer / remplacement | Alle ersetzen / Ersetzung | Reemplazar todo / reemplazo | すべて置換 / 置換 | 全部替换 / 替换 |
| Go to line | Aller à la ligne | Gehe zu Zeile | Ir a la línea | 行へ移動 | 转到行 |
| line / column | ligne / col. | Zeile / Spalte | línea / col. | 行 / 列 | 行 / 列 |
| indexing / reindexing | indexation / réindexation | Indizierung / Neuindizierung | indexando / reindexando | インデックスを作成 / 再作成 | 建立索引 / 重建索引 |
| modified | modifié | geändert | modificado | 変更あり | 已修改 |
| MB | Mo | MB | MB | MB | MB |

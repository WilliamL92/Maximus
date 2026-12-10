# Maximus

**Open, browse, edit and search files of any size**, even hundreds of GB, directly in VS Code, without loading them into memory.

VS Code refuses to open files larger than ~50 MB. Maximus removes this limit entirely with streaming I/O and virtual rendering: your editor stays responsive no matter how big the file is.

## Features

- **Instant open.** A 2 GB file opens in ~3 seconds. No waiting, no memory spike.
- **Full-text search.** Find any needle across the entire file in seconds, with regex, case-sensitivity and whole-word options.
- **Find & Replace.** Replace all occurrences across the file with live progress.
- **Full editing.** Click anywhere to type. Copy, cut and paste, insert and delete lines, undo/redo. Edits are stored in memory and only touch the disk when you save.
- **Smart save.** If your edits don't change line sizes, Maximus patches the file in place (< 50 ms). Otherwise it performs a surgical binary rewrite.
- **Go to Line** (`Ctrl+G`). Jump to any line/column instantly, even in a 40-million-line file.
- **Multiple cursors** (`Ctrl+D`). Double-click a word or press `Ctrl+D`, then add its next occurrences one by one, even far away in the file, and type at all of them at once.
- **Syntax highlighting.** 35+ languages highlighted on visible lines only, with no overhead.
- **Works everywhere.** Linux, macOS, Windows. No native dependencies.
- **Speaks your language.** The editor follows VS Code's display language: English, French, German, Spanish, Japanese or Simplified Chinese.

## How to use

1. Right-click any file in the Explorer
2. Select **Open With...** then choose **Maximus**
3. That's it: browse, search and edit as you would in any text editor

Maximus never replaces your default editor. It's always available via "Open With..." for any file.

## Selecting and editing

- **Select with the mouse.** Click to place the cursor, drag or `Shift+Click` to select, double-click to select a word. `Ctrl+A` selects the whole file.
- **Select whole lines** with `Ctrl+L`, as in VS Code. It selects the cursor's line with its line break, and each press adds the next line. With several cursors, each one selects its own lines.
- **Edit as in any editor.** Type, `Backspace`, `Delete`, `Enter` and `Tab` work as usual. Changes stay in memory until you save with `Ctrl+S`, and VS Code's undo and redo take them back.
- **Copy, cut and paste** with `Ctrl+C`, `Ctrl+X` and `Ctrl+V`, or VS Code's Edit menu, as in VS Code. With nothing selected, `Ctrl+C` copies the whole line and `Ctrl+X` cuts it; a line copied that way is pasted above the cursor's line. A selection reaching lines far off screen is copied too, up to 4 MB.
- **Select the next occurrence** with `Ctrl+D`, as in VS Code. With nothing selected, the first press selects the word under the cursor. Each press then adds the next place where the selected text appears, even far away in the file, going on from the top after the end, until every occurrence is selected. A word that `Ctrl+D` picked itself only matches whole words with the same case; text you selected yourself follows the search bar's **Aa** (match case) and **⟦W⟧** (whole word) options.
- **Type at every cursor.** Once `Ctrl+D` has added cursors, what you type, `Backspace`, `Delete`, `Enter`, `Tab`, the arrows, `Home` and `End` act at all of them. `Escape` or a click goes back to a single cursor.
- **Copy and paste at every cursor.** Each cursor copies its own selection. Pasting gives each cursor its own piece when there are as many pieces, or lines, as cursors; otherwise every cursor gets the whole text.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+F` | Search |
| `Ctrl+H` / `Ctrl+Shift+F` | Search & Replace |
| `Ctrl+G` | Go to line |
| `Ctrl+S` | Save |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / cut / paste; with nothing selected, copy or cut the whole line |
| `Ctrl+A` | Select all |
| `Ctrl+L` | Select the line; press again to add the next one |
| `Double-click` | Select word |
| `Ctrl+D` | Select the word, then add its next occurrence |
| `Escape` | Close the open bar, or go back to a single cursor |
| `Shift+Click` / `Shift+Arrows` | Extend selection |
| `Ctrl+Home` / `Ctrl+End` | Go to the start / end of the file |

On macOS, use `Cmd` instead of `Ctrl`.

## Configuration

| Setting | Default | Description |
|---|---|---|
| `maximus.indexEveryNLines` | 1000 | Indexing granularity (lower = more RAM, faster line access) |
| `maximus.bufferLines` | 20 | Extra lines pre-loaded above/below the viewport |
| `maximus.searchWorkers` | auto | Number of CPU cores used for search and indexing |
| `maximus.durableSave` | off | Wait until a rewritten file is physically on disk before it replaces the original. Safer against power cuts, but saves of large files take longer |

## Supported languages (syntax highlighting)

JSON, YAML, TOML, XML, HTML, CSS, SQL, Markdown, JavaScript, TypeScript, Python, Java, C/C++, C#, Go, Rust, Ruby, PHP, Swift, Kotlin, Scala, Lua, R, Dart, Shell scripts, Dockerfiles, Makefiles, and more.

Any file without a recognized extension is displayed as plain text with no performance cost.

## Known limitations

- Encoding: UTF-8 only (for now)
- Very long lines (> 64 KB) are visually truncated; they can be replaced or deleted as a whole, but not edited in place
- Copy and paste carry up to 4 MB of text at a time, and only the part shown of a line over 64 KB can be copied
- Search, and `Ctrl+D` beyond the lines on screen, read the file as last saved: save first to find text you have just typed
- `Ctrl+D` works on a selection within a single line
- With several cursors, undo takes back the change at each cursor one at a time, and goes back to a single cursor

## Install

Search **"Maximus"** in the VS Code Extensions panel, or [install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=maximus1.maximus).

## Links

- [GitHub](https://github.com/WilliamL92/Maximus)
- [Changelog](https://github.com/WilliamL92/Maximus/releases)
- [Report an issue](https://github.com/WilliamL92/Maximus/issues)

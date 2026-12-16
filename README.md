# Maximus

**Open, browse, edit and search files of any size**, even hundreds of GB, directly in VS Code, without loading them into memory.

VS Code refuses to open files larger than ~50 MB. Maximus removes this limit entirely with streaming I/O and virtual rendering: your editor stays responsive no matter how big the file is.

## Features

- **Instant open.** A 2 GB file opens in ~3 seconds. No waiting, no memory spike.
- **Full-text search.** Find any needle across the entire file in seconds, with regex, case-sensitivity and whole-word options.
- **Find & Replace.** Replace all occurrences across the file with live progress.
- **Full editing.** Click anywhere to type. Copy, cut and paste, insert and delete lines, undo/redo. Edits are stored in memory and only touch the disk when you save.
- **Smart save.** If your edits don't change line sizes, Maximus patches the file in place (< 50 ms). Otherwise it performs a surgical binary rewrite, which on a Mac, or on a btrfs or XFS disk, only writes from your first change onward.
- **Go to Line** (`Ctrl+G`). Jump to any line/column instantly, even in a 40-million-line file.
- **Multiple cursors** (`Ctrl+D`). Double-click a word or press `Ctrl+D`, then add its next occurrences one by one, even far away in the file, and type at all of them at once.
- **Syntax highlighting.** 35+ languages highlighted on visible lines only, with no overhead.
- **Works everywhere.** Linux, macOS, Windows. No native dependencies.
- **Speaks your language.** The editor follows VS Code's display language: English, French, German, Spanish, Japanese or Simplified Chinese.

## Performance

<!-- readme-bench since v0.1.5, hot path: cdc7e67c690c66f8 -->
How much faster this version is than version 0.1.5, on log files of 1 GB, 5 GB and 10 GB. Each cell reads: version 0.1.5 → this version (how many times faster, or smaller for memory).

| Operation | 1 GB | 5 GB | 10 GB |
| --- | --- | --- | --- |
| Open (every line indexed) | 181 ms → 170 ms (1.1×) | 490 ms → 485 ms (1.0×) | 886 ms → 829 ms (1.1×) |
| Search a common word | 291 ms → 159 ms (1.8×) | 807 ms → 565 ms (1.4×) | 1.5 s → 1.1 s (1.4×) |
| Search a rare text | 177 ms → 107 ms (1.7×) | 662 ms → 492 ms (1.3×) | 1.2 s → 955 ms (1.2×) |
| Search a regular expression | 298 ms → 168 ms (1.8×) | 1.3 s → 729 ms (1.8×) | 2.7 s → 1.4 s (1.9×) |
| Search with case and whole word | 236 ms → 171 ms (1.4×) | 616 ms → 460 ms (1.3×) | 935 ms → 883 ms (1.1×) |
| `Ctrl+D` to a match off screen | 20 ms → 0.9 ms (22×) | 20 ms → 0.8 ms (25×) | 20 ms → 0.9 ms (22×) |
| 200 jumps through the file | 22 ms → 22 ms (1.0×) | 25 ms → 28 ms (0.9×) | 23 ms → 28 ms (0.8×) |
| Save a line of the same length | 2.0 ms → 2.0 ms (1.0×) | 2.0 ms → 4.0 ms (0.5×) | 3.0 ms → 2.0 ms (1.5×) |
| Save a shorter line | 419 ms → 401 ms (1.0×) | 3.4 s → 6.5 s (0.5×) | 6.7 s → 7.7 s (0.9×) |
| Save a line split in two | 422 ms → 459 ms (0.9×) | 2.0 s → 3.0 s (0.7×) | 18 s → 5.6 s (3.2×) |
| Replace All | 1.4 s → 1.2 s (1.2×) | 8.2 s → 5.8 s (1.4×) | 26 s → 32 s (0.8×) |
| Peak memory | 1.9 GB → 645 MB (3.0×) | 1.7 GB → 633 MB (2.8×) | 2.0 GB → 636 MB (3.2×) |

Measured on 2026-12-16 with `npm run bench:readme`, the best of 2 runs, on one machine: Intel(R) Core(TM) i7-14700K, 28 threads, 32 GB of memory, win32.
<!-- /readme-bench -->

## How to use

1. Right-click any file in the Explorer
2. Select **Open With...** then choose **Maximus**
3. That's it: browse, search and edit as you would in any text editor

Maximus never replaces your default editor. It's always available via "Open With..." for any file.

## Selecting and editing

- **Select with the mouse.** Click to place the cursor, drag or `Shift+Click` to select, double-click to select a word. `Ctrl+A` selects the whole file.
- **Select whole lines** with `Ctrl+L`, as in VS Code. It selects the cursor's line with its line break, and each press adds the next line. With several cursors, each one selects its own lines.
- **Edit as in any editor.** Type, `Backspace`, `Delete`, `Enter` and `Tab` work as usual. As in VS Code, `Tab` over a selection of several lines indents them, and `Shift+Tab` takes one indentation step off the lines under the cursors. Changes stay in memory until you save with `Ctrl+S`, and VS Code's undo and redo take them back.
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
| `Tab` / `Shift+Tab` | Indent / outdent the selected lines |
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

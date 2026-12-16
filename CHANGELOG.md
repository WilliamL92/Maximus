# What's new in Maximus

This file lists, in plain language, what changes in each version of
the extension. The Marketplace shows it in the **Changelog** tab, and
each GitHub Release carries the section of its version.

> **For contributors:** write entries for the people using the
> extension, not for developers. Talk about what someone will *see* or
> *be able to do*, not how it's built. Skip purely internal changes
> that nobody using the extension would notice. Use short sentences,
> start with a verb (*Add…*, *Fix…*, *Improve…*, *Speed up…*), and
> avoid jargon (no file names, no library names, no acronyms).
>
> **Keep the list short and synthetic.** Group the pieces of a big
> change under a single headline bullet: long lists bury what matters.
>
> The CI workflow moves `[Unreleased]` under the new version number on
> every push to `master` and ships that section as the release notes.
> See `.claude/skills/release-flow/SKILL.md` for the full pipeline.

## [Unreleased]

## [0.1.6] - 2026-12-16

- **Speed up opening, searching, Ctrl+D and Replace All on very large
  files, with much less memory.** Searches that find few matches and
  regular expressions gain the most, up to twice as fast. Ctrl+D reaches
  an occurrence far away about twenty times faster, and a search uses
  less than half the memory it did. The Marketplace page now shows the
  measured gains on files of 1, 5 and 10 GB.
- **Save faster on a Mac and on some Linux disks.** When an edit changes
  the length of a line, only the part of the file from your first change
  onward is written again, instead of the whole file.
- **Fix Ctrl+D stalling on very long lines.** Selecting the next
  occurrence could take minutes when many occurrences sat on a line too
  long to be shown, or on lines you had deleted.
- **Fix searches with hundreds of millions of results.** Every result is
  now counted and can be reached, the last one included, and the editor
  no longer looks stuck while a search runs. After a save, the number of
  results is brought up to date.
- **Fix the cursor on lines with tabs.** The cursor stands on the
  character it edits, and a click lands where you point. `Shift+Tab`
  takes one indentation step off the lines, and `Tab` over several lines
  indents them, as in VS Code. Tabs follow your tab size setting, in TSV
  files too.
- **Keep the Maximus tab open** when you open another file from the
  Explorer: a huge file is no longer closed and indexed again.
- **Fix Go to Line (`Ctrl+G`).** The line number you type reaches the
  editor's own bar again, instead of a VS Code box that cannot go to a
  line in this editor, and `Enter` no longer adds an empty line where you
  land. It also works from the Explorer, and from the Command Palette.
- **Show a progress bar while saving.** A save that takes a moment shows
  how far it got, then how far the file is read again when it has to be.
  Every progress bar now moves at each tenth of a percent and shows the
  real progress, without lagging behind.

## [0.1.5] - 2026-12-10

- **Copy, cut and paste work in the editor.** `Ctrl+C`, `Ctrl+X`,
  `Ctrl+V` and VS Code's Edit menu behave as in VS Code: with nothing
  selected they copy or cut the whole line, a line copied that way is
  pasted above the cursor's line, and each cursor copies and pastes its
  own text. A selection reaching lines far off screen is copied too, up
  to 4 MB at a time.
- **Ctrl+D selects the next occurrence, as in VS Code.** The first press
  selects the word under the cursor, each press after it adds the next
  place where it appears, even far away in a huge file. What you type then
  goes to every selection at once, and Escape goes back to a single cursor.
- **Ctrl+L selects the whole line, as in VS Code.** Each press adds the
  next line, line break included, ready to copy, cut or delete. With
  several cursors, each one selects its own lines.
- **Maximus speaks your language.** The editor, its messages and its
  settings follow the display language of VS Code: English, French, German,
  Spanish, Japanese or Simplified Chinese. A few status messages now read
  differently, such as “Saved (2048.0 MB)”.
- **Saving is safer.** A file another program changed since you opened it
  is no longer overwritten: Maximus tells you instead. Saves keep the
  file's permissions and owner, write through links to the real file,
  refuse a read-only file, keep each line's own line ending and the final
  line break, and no longer fail on Windows with a permission error.
- **A new setting can wait for the disk.** With *Durable Save* on, a
  rewritten file is physically on the disk before it replaces the
  original, so a power cut right after a save cannot damage it. Saves of
  large files take longer, so it is off by default.
- **What you type always lands where you see it.** Keys typed while the
  file is saved or replaced, or right after an undo, no longer land on the
  wrong line: when the text changed meanwhile, the view reloads instead.
  Lines longer than 64 KB, shown cut, can only be replaced or deleted
  whole, so their hidden part is never lost.
- **Large files open, search and save faster, in less memory.** Replace All
  no longer slows VS Code down, and a save that adds or removes lines no
  longer reads the whole file a second time.
- **The first lines of a very large file show when it opens.** On files of
  more than about 1.6 million lines, the first twenty lines stayed hidden
  above the top of the editor.
- **Replace All works on Windows.** It used to stop with a permission
  error every time.
- **Replace All and Save As handle very large files.** They no longer run
  out of memory and stop the extension on files of several gigabytes.
- **Search always highlights the match it lands on.** On large files the
  match was sometimes left unmarked after a search.
- **Search says when it stops counting.** When a search finds more results
  than Maximus can keep, the count ends with “+” instead of filling the
  memory. Regular expression searches no longer miss matches in large
  files, and whole word searches no longer skip some matches.
- **Undo puts back the right text.** Undoing a change on a line just below
  a line you added could restore the wrong text.
- **Save As keeps the lines you add at the end of a file.** They were left
  out of the new copy.
- **The file stays readable when a save fails.** Its lines no longer stop
  loading, so you can try again.
- **Closing a file lets go of it.** A file closed right after a Replace All,
  or while it was still opening, could stay in use in the background: on
  Windows, saving it again could then fail with a permission error.
- **A click puts the cursor where you click, and a double click selects the
  word.** A double click usually selected nothing at all. Once the text was
  scrolled sideways, the cursor landed a few characters to the left of the
  click, and a drag or a double click selected the wrong text. Pressing the
  horizontal scroll bar no longer moves the cursor to the bottom line.
- **The scroll bar of a very large file follows the mouse to the end.**
  Dragged, it no longer jumps back and forth while the lines load, its
  bottom shows the last line of the file, and the text follows it again
  when you drag it back up. Text scrolled sideways no longer slides back to
  the left edge while you scroll down.
- **The text stays still when the cursor moves near the top of a file.**
  In the first twenty lines, each arrow key scrolled the text to put the
  cursor's line at the top, and the cursor could go past the bottom of
  the editor without the text following it. `Ctrl+D` now also brings into
  view a match found just below the editor.

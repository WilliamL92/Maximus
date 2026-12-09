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

- **Maximus speaks your language.** The editor, its messages and its
  settings follow the display language of VS Code: English, French, German,
  Spanish, Japanese or Simplified Chinese. A few status messages now read
  differently, such as “Saved (2048.0 MB)”.
- **The first lines of a very large file show when it opens.** On files of
  more than about 1.6 million lines, the first twenty lines stayed hidden
  above the top of the editor.
- **Replace All works on Windows.** It used to stop with a permission
  error every time.
- **Replace All and Save As handle very large files.** They no longer run
  out of memory and stop the extension on files of several gigabytes.
- **Search always highlights the match it lands on.** On large files the
  match was sometimes left unmarked after a search.
- **Undo puts back the right text.** Undoing a change on a line just below
  a line you added could restore the wrong text.
- **Save As keeps the lines you add at the end of a file.** They were left
  out of the new copy.
- **The file stays readable when a save fails.** Its lines no longer stop
  loading, so you can try again.

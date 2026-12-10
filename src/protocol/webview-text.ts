/** Every word the webview shows, in English. The host hands the webview this
 *  table in the user's language (i18n skill); `{0}`, `{1}` mark arguments,
 *  filled by `formatText`. */
export const webviewText = {
  indexing: "Indexing…",
  indexingPercent: "Indexing… {0}%",
  done: "Done",
  opened: "{0} ({1} MB)",
  modified: "● modified",
  saving: "Saving…",
  savingPercent: "Saving… {0}%",
  reindexing: "Reindexing…",
  saved: "Saved ({0} MB)",
  savedAfterReplace: "Saved after replacement ({0} MB)",
  saveError: "Save error: {0}",
  replaceError: "Replace error: {0}",
  error: "Error: {0}",
  save: "Save",
  saveShortcut: "Ctrl+S",
  searchPlaceholder: "Search…",
  previousShortcut: "Shift+Enter",
  nextShortcut: "Enter",
  closeShortcut: "Esc",
  searchingPercent: "Searching… {0}%",
  foundSoFar: "{0}+ found…",
  found: "{0} found",
  noResults: "No results",
  hitPosition: "{0} / {1}",
  tooManyHits: "Too many results: only the first ones are listed.",
  waitingForIndexing: "Waiting for indexing…",
  replacePlaceholder: "Replace with…",
  replaceAll: "Replace All",
  confirming: "Confirming…",
  replacingPercent: "Replacing… {0}%",
  replacingPercentCount: "Replacing… {0}% ({1})",
  replacements: "{0} replacement(s)",
  replaceLock:
    "Replace in progress: editing is disabled until it ends, to avoid conflicts. " +
    "Search, navigation and scrolling remain available.",
  gotoPlaceholder: "Go to line (1 to {0})",
  gotoInvalid: "invalid",
  gotoOutOfRange: "out of range",
  gotoLine: "→ line {0}",
  gotoLineColumn: "→ line {0}, col {1}",
  lineTruncated: "…[line truncated]",
  copyTooLarge: "The selection is too large to copy: {0} MB at most.",
  pasteTooLarge: "The text to paste is too large: {0} MB at most.",
  copyCutLine: "Lines over 64 KB are shown cut short: only their shown part can be copied.",
  copyStale: "The file changed during the copy: nothing was copied.",
};

export type WebviewText = Record<keyof typeof webviewText, string>;

/** The table in the user's language. Each English text is its own key in the
 *  l10n bundles; `translate` keeps the placeholders for the webview to fill. */
export function translateWebviewText(translate: (english: string) => string): WebviewText {
  const entries = Object.entries(webviewText).map(([key, english]) => [key, translate(english)]);
  return Object.fromEntries(entries) as WebviewText;
}

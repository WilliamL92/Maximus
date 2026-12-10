import { MaximusError, MaximusErrorCode } from "../../domain/errors/MaximusError";
import { safeErrorMessage } from "../../domain/errors/safe-error-message";
import { InvalidRegexError } from "../../domain/search/matcher";
import { Translator } from "../ports/HostServices";

const ours: Record<MaximusErrorCode, (translator: Translator) => string> = {
  staleRange: (translator) => translator.t("The lines changed since this edit was made."),
  partialLine: (translator) => translator.t("This line is too long to be edited here (it is displayed truncated). It was left unchanged."),
  changedOnDisk: (translator) =>
    translator.t(
      "The file was changed on disk by another program since it was opened, so the pending edits cannot be applied safely. Run \"File: Revert File\" to reload it.",
    ),
  truncatedOnDisk: (translator) => translator.t("The file was truncated on disk since it was opened. Reopen it before saving."),
  incompleteWrite: (translator) => translator.t("The file could not be written completely (disk full?). The original file is unchanged."),
  changedWhileSaving: (translator) =>
    translator.t("Unexpected end of file while saving: the file changed on disk. The original file is unchanged."),
  notRegularFile: (translator) => translator.t("Not a regular file: refusing to overwrite it."),
  writeFailed: (translator) => translator.t("Write failed (no space left on device?)."),
  regexLineTooLong: (translator) =>
    translator.t("A line is too long (over 256 MB) for a regular-expression replace. The file was left unchanged."),
  fileGone: (translator) => translator.t("The file no longer exists."),
};

/** The error as the webview may show it: translated when it is ours, the
 *  first line of the system's message otherwise. */
export function describeError(error: unknown, translator: Translator): string {
  if (error instanceof InvalidRegexError) return safeErrorMessage(translator.t("Invalid regex: {0}", error.detail));
  if (error instanceof MaximusError) return ours[error.maximusCode](translator);
  return safeErrorMessage(error ?? translator.t("Unknown error"));
}

/** A failed write, its usual causes in plain words: the raw system message
 *  (`EPERM: operation not permitted, rename …`) says little to most users. */
export function describeWriteError(error: unknown, translator: Translator, windows: boolean): string {
  const code = (error as { code?: unknown } | null)?.code;
  switch (code) {
    case "EPERM":
    case "EBUSY":
      return windows
        ? translator.t("The file is in use by another program or is read-only, so it could not be replaced ({0}). Close the other program and save again.", code)
        : translator.t("The file could not be replaced: operation not permitted ({0}).", code);
    case "EACCES":
      return translator.t("Permission denied: the file or its folder is read-only (EACCES).");
    case "EROFS":
      return translator.t("The file is on a read-only file system (EROFS).");
    case "ENOSPC":
    case "EDQUOT":
      return translator.t("Not enough free disk space to write the file ({0}). The original file is unchanged.", code);
    case "ENOENT":
      return translator.t("The file or its folder no longer exists (ENOENT).");
    default:
      return describeError(error, translator);
  }
}

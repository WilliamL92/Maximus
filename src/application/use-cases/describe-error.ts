import { safeErrorMessage } from "../../domain/errors/safe-error-message";
import { InvalidRegexError } from "../../domain/search/matcher";
import { Translator } from "../ports/HostServices";

/** The error as the webview may show it: translated when it is ours, the
 *  first line of the system's message otherwise. */
export function describeError(error: unknown, translator: Translator): string {
  if (error instanceof InvalidRegexError) return safeErrorMessage(translator.t("Invalid regex: {0}", error.detail));
  return safeErrorMessage(error ?? translator.t("Unknown error"));
}

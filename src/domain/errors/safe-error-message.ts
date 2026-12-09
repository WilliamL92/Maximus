const maxLength = 500;

function messageOf(error: unknown): string | undefined {
  if ((typeof error !== "object" && typeof error !== "function") || error === null) return undefined;
  const { message } = error as { message?: unknown };
  return typeof message === "string" ? message : undefined;
}

/** What of an error may reach the webview: the first line of its message,
 *  capped, so a stack trace or a long path never crosses the boundary. */
export function safeErrorMessage(error: unknown): string {
  const raw = messageOf(error) ?? String(error ?? "Unknown error");
  const firstLine = raw.split(/\r?\n/, 1)[0] ?? "";
  return firstLine.length > maxLength ? `${firstLine.slice(0, maxLength)}…` : firstLine;
}

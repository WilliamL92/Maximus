import { maxClipboardLength } from "../../protocol/clipboard";

/** Line breaks as the editor types them: `\r\n` and a lone `\r` become `\n`. */
export function normalizeBreaks(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** What a paste needs to know of its copy, as VS Code's editor keeps it. */
export interface CopyMeta {
  /** One caret that selected nothing: its line goes above a caret. */
  readonly fromEmptySelection: boolean;
  /** One text per caret: a paste at as many carets gives each its own. */
  readonly multicursorText: readonly string[] | null;
}

export const editorDataType = "vscode-editor-data";

/** Its pieces repeat the text, escaped: twice its size at most. */
const maxDataLength = 2 * maxClipboardLength + 1024;

/** As VS Code's editor writes it: a paste there works as after its own copy. */
export function writeCopyMeta(meta: CopyMeta): string {
  const { fromEmptySelection, multicursorText } = meta;
  return JSON.stringify({ version: 1, isFromEmptySelection: fromEmptySelection, multicursorText, mode: null });
}

/** What another program put on the clipboard: null unless it is sound. */
export function readCopyMeta(data: string): CopyMeta | null {
  if (data === "" || data.length > maxDataLength) return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { version, isFromEmptySelection, multicursorText } = value as Record<string, unknown>;
  if (version !== 1) return null;
  const pieces = Array.isArray(multicursorText) && multicursorText.every((piece) => typeof piece === "string");
  return {
    fromEmptySelection: isFromEmptySelection === true,
    multicursorText: pieces ? multicursorText.map((piece: string) => normalizeBreaks(piece)) : null,
  };
}

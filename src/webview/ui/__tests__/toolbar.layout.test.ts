import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { HostEvent } from "../../../protocol/HostEvent";
import { languages, overflowsNow, showEditor } from "../../../test/layout/scene";

// The toolbar and the index bar, in every language, in the smallest editor
// VS Code lays out (640×360): words wrap, none is cut (ADR 0013).

const totalBytes = 2 * 1024 ** 3;
const ready: HostEvent = { type: "ready", totalLines: 40_000_000, totalBytes, fileName: "server.log", language: "plaintext", rev: 0, seen: 0 };

describe.each(languages)("the toolbar in %s", (language) => {
  it("shows the index progress while the file opens", async () => {
    const { receive, text } = showEditor(language);
    receive(
      { type: "indexing", state: "start" },
      { type: "indexing", state: "progress", bytesRead: totalBytes / 2, totalBytes, linesIndexed: 20_000_000 },
    );
    expect(await overflowsNow(language, [text.indexing, text.save, formatText(text.indexingPercent, "50.0")])).toEqual([]);
  });

  it("shows the open file and its modified mark", async () => {
    const { receive, text } = showEditor(language);
    receive(ready, { type: "dirty", dirty: true });
    const opened = formatText(text.opened, "server.log", "2048.0");
    expect(await overflowsNow(language, [opened, text.modified, text.done])).toEqual([]);
  });

  it("shows the save progress, then the saved size", async () => {
    const { receive, text } = showEditor(language);
    receive(ready, { type: "dirty", dirty: true }, { type: "saveStart", totalBytes });
    receive({ type: "saveProgress", bytesProcessed: totalBytes / 2, totalBytes });
    expect(await overflowsNow(language, [text.saving, formatText(text.savingPercent, "50.0")])).toEqual([]);
    receive({ type: "saveStage", stage: "reindex" });
    expect(await overflowsNow(language, [text.reindexing])).toEqual([]);
    receive({ type: "saved", totalLines: 40_000_000, totalBytes, rev: 0, seen: 0 });
    expect(await overflowsNow(language, [formatText(text.saved, "2048.0")])).toEqual([]);
  });

  it("shows an error in full", async () => {
    const { receive, text } = showEditor(language);
    const message = "EACCES: permission denied, open 'C:\\Users\\me\\logs\\server.log'";
    receive(ready, { type: "saveError", message });
    expect(await overflowsNow(language, [formatText(text.saveError, message)])).toEqual([]);
    receive({ type: "error", message });
    expect(await overflowsNow(language, [formatText(text.error, message)])).toEqual([]);
  });
});

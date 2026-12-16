import { describe, expect, it } from "vitest";
import { formatText } from "../../../protocol/format-text";
import { HostEvent } from "../../../protocol/HostEvent";
import { languages, overflowsNow, showEditor } from "../../../test/layout/scene";

// The search, replace and go-to-line bars, in every language, in the smallest
// editor VS Code lays out (640×360): words wrap, none is cut (ADR 0013).

const totalBytes = 2 * 1024 ** 3;
const totalLines = 40_000_000;
const ready: HostEvent = { type: "ready", totalLines, totalBytes, fileName: "server.log", language: "plaintext", rev: 0, seen: 0 };
const count = (n: number) => n.toLocaleString();

describe.each(languages)("the bars in %s", (language) => {
  it("shows the search field, its progress, its count and the hit position", async () => {
    const { editor, receive, posted, type, text } = showEditor(language);
    receive(ready);
    editor.search.open(false);
    expect(await overflowsNow(language, [])).toEqual([]);
    type("searchInput", "timeout");
    editor.search.run();
    const { requestId } = posted("search");
    receive({ type: "searchCount", requestId, count: 12_345_678 });
    receive({ type: "searchProgress", requestId, bytesRead: totalBytes / 2, totalBytes });
    const progress = formatText(text.searchingPercent, "50.0");
    expect(await overflowsNow(language, [formatText(text.foundSoFar, count(12_345_678)), progress])).toEqual([]);
    receive({ type: "searchDone", requestId, totalHits: 12_345_678 });
    expect(await overflowsNow(language, [formatText(text.found, count(12_345_678))])).toEqual([]);
    editor.search.navigate("next");
    const hit = { line: 1_233, column: 4, length: 7, index: 1_233 };
    receive({ type: "hitNav", requestId: posted("queryHitNav").requestId, hit, total: 12_345_678 });
    const position = formatText(text.hitPosition, count(1_234), count(12_345_678));
    expect(await overflowsNow(language, [position])).toEqual([]);
    receive({ type: "searchDone", requestId, totalHits: 9_876_543_210 });
    expect(await overflowsNow(language, [formatText(text.hitPosition, count(1_234), count(9_876_543_210))])).toEqual([]);
  });

  it("shows no results", async () => {
    const { editor, receive, posted, type, text } = showEditor(language);
    receive(ready);
    editor.search.open(false);
    type("searchInput", "nothing like this");
    editor.search.run();
    receive({ type: "searchDone", requestId: posted("search").requestId, totalHits: 0 });
    expect(await overflowsNow(language, [text.noResults])).toEqual([]);
  });

  it("shows the replace row, the lock banner and the replace progress", async () => {
    const { editor, receive, type, text } = showEditor(language);
    receive({ type: "indexing", state: "start" });
    editor.search.open(true);
    expect(await overflowsNow(language, [text.replaceAll])).toEqual([]);
    type("searchInput", "timeout");
    type("replaceInput", "time limit");
    editor.replace.run();
    expect(await overflowsNow(language, [text.waitingForIndexing])).toEqual([]);
    receive(ready, { type: "replaceProgress", bytesProcessed: totalBytes / 2, totalBytes, replacements: 1_234_567 });
    const replacing = formatText(text.replacingPercentCount, "50.0", count(1_234_567));
    expect(await overflowsNow(language, [text.replaceLock, replacing])).toEqual([]);
    receive({ type: "replaceDone", replacements: 1_234_567, totalLines, totalBytes, rev: 1, seen: 0 });
    const done = [formatText(text.replacements, count(1_234_567)), formatText(text.savedAfterReplace, "2048.0")];
    expect(await overflowsNow(language, done)).toEqual([]);
  });

  it("asks the host to confirm a Replace All", async () => {
    const { editor, receive, type, text } = showEditor(language);
    receive(ready);
    editor.search.open(true);
    type("searchInput", "timeout");
    editor.replace.run();
    expect(await overflowsNow(language, [text.confirming])).toEqual([]);
    receive({ type: "replaceError", message: "EBUSY: resource busy or locked" });
    expect(await overflowsNow(language, [formatText(text.replaceError, "EBUSY: resource busy or locked")])).toEqual([]);
  });

  it("shows the go-to-line field and its hints", async () => {
    const { editor, receive, type, text } = showEditor(language);
    receive(ready);
    editor.goto.open();
    type("gotoInput", "");
    expect(await overflowsNow(language, [])).toEqual([]);
    type("gotoInput", "12345:67");
    editor.goto.showHint();
    expect(await overflowsNow(language, [formatText(text.gotoLineColumn, 12345, 67)])).toEqual([]);
    type("gotoInput", "99999999");
    editor.goto.showHint();
    expect(await overflowsNow(language, [text.gotoOutOfRange])).toEqual([]);
    type("gotoInput", "abc");
    editor.goto.apply();
    expect(await overflowsNow(language, [text.gotoInvalid])).toEqual([]);
  });
});

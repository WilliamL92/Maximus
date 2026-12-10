import { describe, expect, it } from "vitest";
import { AbortFlag } from "../../../domain/cancel/AbortFlag";
import { maxQueryLength } from "../../../protocol/WebviewRequest";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";
import { maxEditLength } from "../parse-request";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };

describe("WebviewRouter", () => {
  it("drops anything that is not a known message, and everything once closed", async () => {
    const { router, session, posted } = await wiredSession(["a"]);
    for (const message of [null, "save", { type: 3 }, { type: "unknown" }, { type: "webviewReady" }]) await router.dispatch(message);
    session.dispose();
    await router.dispatch({ type: "requestLines", start: 0, end: 1, requestId: 1 });
    expect(posted).toEqual([]);
  });

  it("serves line windows and drops malformed ones", async () => {
    const { router, posted } = await wiredSession(["a", "b"]);
    await router.dispatch({ type: "requestLines", start: 0, end: 2, requestId: 1 });
    await router.dispatch({ type: "requestLines", start: 2, end: 0, requestId: 2 });
    await router.dispatch({ type: "requestLines", start: 0, end: 2, requestId: "3" });
    expect(posted).toEqual([{ type: "lines", requestId: 1, start: 0, lines: ["a", "b"], totalLines: 2 }]);
  });

  it("applies well formed line edits and refuses the others", async () => {
    const { router, session, posted } = await wiredSession(["a", "b"]);
    await router.dispatch({ type: "edit", line: 1, content: "B", prev: "b", rev: 0 });
    for (const bad of [{ line: -1, content: "x" }, { line: 0, content: "x".repeat(maxEditLength + 1) }, { line: 0, content: 5 }]) {
      await router.dispatch({ type: "edit", ...bad, rev: session.rev });
    }
    expect(session.overlay.snapshot().patches).toEqual([[1, "B"]]);
    expect(eventsOf(posted, "error")).toHaveLength(3);
    expect(session.editsSeen).toBe(4);
  });

  it("answers every range edit, a malformed one included", async () => {
    const { router, posted } = await wiredSession(["ab"]);
    const range = { fromLine: 0, fromCol: 1, toLine: 0, toCol: 1 };
    await router.dispatch({ type: "editRange", ...range, replacement: "\n", requestId: 5, rev: 0 });
    await router.dispatch({ type: "editRange", ...range, fromCol: 2, replacement: "", requestId: 6, rev: 0 });
    expect(eventsOf(posted, "editRangeApplied").map((event) => [event.requestId, event.undone])).toEqual([
      [5, false],
      [6, true],
    ]);
  });

  it("refuses an edit that failed half way, so the webview does not wait for it", async () => {
    const { router, session, posted } = await wiredSession(["a"]);
    const reader = session.reader;
    if (!reader) throw new Error("reader expected");
    session.reader = { ...reader, closed: false, readLine: async () => Promise.reject(new Error("EIO: read failed")) };
    session.overlay.insertions.set(0, []);
    await router.dispatch({ type: "editRange", fromLine: 0, fromCol: 0, toLine: 0, toCol: 0, replacement: "x", requestId: 9, rev: 0 });
    expect(eventsOf(posted, "error").map((event) => event.message)).toEqual(["Edit failed: EIO: read failed"]);
    expect(eventsOf(posted, "editRangeApplied").map((event) => event.requestId)).toEqual([9]);
  });

  it("starts valid searches, answers about their hits, and cancels", async () => {
    const { router, session, posted, searchEngine } = await wiredSession(["a", "a", "a"]);
    await router.dispatch({ type: "search", ...query, isRegex: "", requestId: 1 });
    await router.dispatch({ type: "search", ...query, query: "x".repeat(maxQueryLength + 1), requestId: 2 });
    await router.dispatch({ type: "search", ...query, requestId: null });
    await session.search?.done;
    expect(searchEngine.queries).toEqual([{ ...query, workers: 3 }]);
    await router.dispatch({ type: "queryHitsRange", requestId: 3, lineFrom: 5, lineTo: 1 });
    await router.dispatch({ type: "queryHitsRange", requestId: "4", lineFrom: 0, lineTo: 1 });
    await router.dispatch({ type: "queryHitNav", requestId: 5, direction: "prev", currentIndex: 1.5 });
    await router.dispatch({ type: "queryHitNav", requestId: 6.5, direction: "next", currentIndex: 0 });
    expect(eventsOf(posted, "hitsRange")).toEqual([{ type: "hitsRange", requestId: 3, hits: [] }]);
    expect(eventsOf(posted, "hitNav")).toEqual([{ type: "hitNav", requestId: 5, hit: { line: 2, column: 0, length: 2, index: 2 }, total: 3, truncated: false }]);
    const abort = new AbortFlag();
    session.search = { abort, query, requestId: 7, done: Promise.resolve(), started: true, finished: false };
    await router.dispatch({ type: "cancelSearch" });
    expect(abort.aborted).toBe(true);
  });

  it("asks before any Replace All, whatever the message kind", async () => {
    const { router, posted, asked, file } = await wiredSession(["a"]);
    await router.dispatch({ type: "confirmReplaceAll", ...query, replacement: "y" });
    await router.dispatch({ type: "confirmReplaceAll", ...query });
    await router.dispatch({ type: "replaceAll", ...query, replacement: 4 });
    expect(asked).toEqual(["a"]);
    expect(file.lines).toEqual(["y"]);
    expect(posted.filter((event) => event.type !== "replaceProgress").map((event) => event.type)).toEqual([
      "replaceDone",
      "replaceCancelled",
      "replaceError",
    ]);
  });

  it("runs the editor's Save on the Save button", async () => {
    const harness = await wiredSession(["a"]);
    await harness.router.dispatch({ type: "save" });
    expect(harness.saveRuns).toEqual([1]);
  });

  it("starts and stops Ctrl+D searches, and drops malformed ones", async () => {
    const { router, session, posted, matchFinder } = await wiredSession(["a b", "b"]);
    const find = { type: "findNext", query: "b", caseSensitive: 1, wholeWord: 0, fromLine: 0, fromCol: 3, untilLine: 0, untilCol: 2 };
    for (const bad of [{ query: "" }, { query: "a\nb" }, { fromLine: -1 }, { untilCol: 0.5 }, { requestId: "1" }]) {
      await router.dispatch({ ...find, requestId: 1, ...bad });
    }
    expect(session.find).toBeUndefined();
    matchFinder.hold = new Promise(() => undefined);
    await router.dispatch({ ...find, requestId: 2 });
    await router.dispatch({ type: "cancelFindNext" });
    await session.find?.done;
    matchFinder.hold = undefined;
    await router.dispatch({ ...find, requestId: 3 });
    await session.find?.done;
    expect(eventsOf(posted, "nextMatch")).toEqual([
      { type: "nextMatch", requestId: 2, match: null },
      { type: "nextMatch", requestId: 3, match: { line: 1, col: 0, length: 1 } },
    ]);
  });

  it("copies well formed spans and drops malformed ones", async () => {
    const { router, posted, clipboard } = await wiredSession(["ab", "cd"]);
    const spans = [{ fromLine: 0, fromCol: 1, toLine: 1, toCol: 1 }];
    await router.dispatch({ type: "copy", requestId: 1, rev: 0, spans, wholeLines: false });
    await router.dispatch({ type: "copy", requestId: "2", rev: 0, spans, wholeLines: false });
    await router.dispatch({ type: "copy", requestId: 3, rev: 0, spans: [{ fromLine: 1, fromCol: 0, toLine: 0, toCol: 0 }] });
    expect(clipboard).toEqual(["b\nc"]);
    expect(eventsOf(posted, "copied")).toEqual([{ type: "copied", requestId: 1, outcome: "copied" }]);
  });
});

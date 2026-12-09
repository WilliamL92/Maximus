import { describe, expect, it } from "vitest";
import { eventsOf } from "../../__tests__/fakes";
import { routedSession } from "../../__tests__/routed-session";
import { maxEditLength, maxQueryLength } from "../parse-request";

const query = { query: "x", isRegex: false, caseSensitive: false, wholeWord: false };

describe("WebviewRouter", () => {
  it("drops anything that is not a known message", async () => {
    const { router, posted } = await routedSession(["a"]);
    for (const message of [null, "save", { type: 3 }, { type: "unknown" }, { type: "webviewReady" }]) await router.dispatch(message);
    expect(posted).toEqual([]);
  });

  it("serves line windows and drops malformed ones", async () => {
    const { router, posted } = await routedSession(["a", "b"]);
    await router.dispatch({ type: "requestLines", start: 0, end: 2, requestId: 1 });
    await router.dispatch({ type: "requestLines", start: 2, end: 0, requestId: 2 });
    await router.dispatch({ type: "requestLines", start: 0, end: 2, requestId: "3" });
    expect(posted).toEqual([{ type: "lines", requestId: 1, start: 0, lines: ["a", "b"] }]);
  });

  it("applies line edits within bounds only", async () => {
    const { router, session } = await routedSession(["a", "b"]);
    await router.dispatch({ type: "edit", line: 1, content: "B" });
    await router.dispatch({ type: "edit", line: -1, content: "x" });
    await router.dispatch({ type: "edit", line: 0, content: "x".repeat(maxEditLength + 1) });
    await router.dispatch({ type: "edit", line: 0, content: 5 });
    expect(session.overlay.snapshot().patches).toEqual([[1, "B"]]);
  });

  it("applies range edits that are ordered and carry a request id", async () => {
    const { router, posted } = await routedSession(["ab"]);
    const range = { fromLine: 0, fromCol: 1, toLine: 0, toCol: 1 };
    await router.dispatch({ type: "editRange", ...range, replacement: "\n", requestId: 5 });
    await router.dispatch({ type: "editRange", ...range, fromCol: 2, replacement: "", requestId: 6 });
    await router.dispatch({ type: "editRange", ...range, replacement: "", requestId: 7.5 });
    expect(eventsOf(posted, "editRangeApplied").map((event) => event.requestId)).toEqual([5]);
  });

  it("starts valid searches and answers questions about their hits", async () => {
    const { router, posted, searched } = await routedSession(["a"]);
    await router.dispatch({ type: "search", ...query, isRegex: "yes", requestId: 1 });
    await router.dispatch({ type: "search", ...query, query: "x".repeat(maxQueryLength + 1), requestId: 2 });
    await router.dispatch({ type: "search", ...query, requestId: null });
    expect(searched).toEqual([{ ...query, isRegex: true, workers: 3 }]);
    await router.dispatch({ type: "queryHitsRange", requestId: 3, lineFrom: 5, lineTo: 1 });
    await router.dispatch({ type: "queryHitsRange", requestId: "4", lineFrom: 0, lineTo: 1 });
    await router.dispatch({ type: "queryHitNav", requestId: 5, direction: "prev", currentIndex: 1.5 });
    await router.dispatch({ type: "queryHitNav", requestId: 6.5, direction: "next", currentIndex: 0 });
    expect(eventsOf(posted, "hitsRange")).toEqual([{ type: "hitsRange", requestId: 3, hits: [] }]);
    expect(eventsOf(posted, "hitNav")).toEqual([
      { type: "hitNav", requestId: 5, hit: { line: 2, column: 0, length: 1, index: 2 }, total: 3 },
    ]);
  });

  it("raises the running search's abort flag on cancel", async () => {
    const { router, session } = await routedSession(["a"]);
    const abort = { aborted: false };
    session.searchAbort = abort;
    await router.dispatch({ type: "cancelSearch" });
    expect(abort.aborted).toBe(true);
  });

  it("asks before Replace All and answers invalid requests", async () => {
    const { router, posted, asked, replaced } = await routedSession(["a"]);
    await router.dispatch({ type: "confirmReplaceAll", ...query, replacement: "y" });
    await router.dispatch({ type: "confirmReplaceAll", ...query });
    await router.dispatch({ type: "replaceAll", ...query, replacement: "y" });
    await router.dispatch({ type: "replaceAll", ...query, replacement: 4 });
    expect(asked).toEqual(["x"]);
    expect(replaced).toEqual([{ ...query, replacement: "y" }]);
    expect(posted.filter((event) => event.type !== "replaceProgress" && event.type !== "replaceStage")).toEqual([
      { type: "replaceCancelled" },
      { type: "replaceCancelled" },
      { type: "replaceDone", replacements: 0, totalLines: 0, totalBytes: 0 },
      { type: "replaceError", message: "Invalid query or replacement." },
    ]);
  });

  it("runs the editor's Save on the Save button", async () => {
    const { router, saves } = await routedSession(["a"]);
    await router.dispatch({ type: "save" });
    expect(saves).toEqual([1]);
  });
});

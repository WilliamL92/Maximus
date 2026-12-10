import { describe, expect, it } from "vitest";
import { AbortFlag } from "../../../domain/cancel/AbortFlag";
import { HitStore } from "../../../domain/search/HitStore";
import { openSession } from "../../__tests__/fakes";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };

describe("DocumentSession", () => {
  it("posts to the webview only while one shows the file", async () => {
    const { session, posted } = await openSession(["a"]);
    session.post({ type: "dirty", dirty: true });
    session.channel = undefined;
    session.post({ type: "dirty", dirty: false });
    expect(posted).toEqual([{ type: "dirty", dirty: true }]);
  });

  it("stops the running search", async () => {
    const { session } = await openSession(["a"]);
    session.cancelSearch();
    const abort = new AbortFlag();
    session.search = { abort, query, requestId: 1, done: Promise.resolve(), started: true, finished: false };
    session.cancelSearch();
    expect(abort.aborted).toBe(true);
  });

  it("counts the lines shown, edits included", async () => {
    const { session } = await openSession(["a", "b", "c"]);
    session.overlay.deletions.add(1);
    session.overlay.insertions.set(0, ["x", "y"]);
    session.overlay.changed();
    expect([session.originalTotal(), session.virtualTotal()]).toEqual([3, 4]);
  });

  it("forgets its reader even when closing it fails", async () => {
    const { session, file } = await openSession(["a"]);
    file.failClose = true;
    await session.closeReader();
    await session.closeReader();
    expect(session.reader).toBeUndefined();
    expect(file.closed).toBe(1);
  });

  it("keeps no reader once the document closed, even one still opening", async () => {
    const { session, file } = await openSession(["a"], true);
    file.onOpen = () => session.dispose();
    await session.openReader();
    await session.openReader();
    expect([session.reader, file.opened, file.closed]).toEqual([undefined, 1, 1]);
  });

  it("stops everything once, and lets waiting reads go, on dispose", async () => {
    const { session, file } = await openSession(["a"]);
    const abort = new AbortFlag();
    session.search = { abort, query, requestId: 1, done: Promise.resolve(), started: true, finished: false };
    session.hits = new HitStore();
    const cleaned: string[] = [];
    session.onDispose(() => cleaned.push("timer"));
    session.gate.close();
    file.failClose = true;
    session.dispose();
    await session.gate.passed();
    await Promise.resolve();
    expect([session.disposed, session.lifetime.aborted, abort.aborted, session.hits]).toEqual([true, true, true, undefined]);
    expect([cleaned, file.closed]).toEqual([["timer"], 1]);
  });
});

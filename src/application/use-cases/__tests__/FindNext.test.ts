import { describe, expect, it } from "vitest";
import { FakeMatchFinder } from "../../__tests__/fake-match-finder";
import { eventsOf, last, openSession } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";
import { FindNext } from "../FindNext";
import { OriginalLines } from "../OriginalLines";

const word = { query: "foo", caseSensitive: true, wholeWord: true };
const at = (line: number, col: number) => ({ line, col });

async function finding(lines: string[]) {
  const harness = await openSession(lines);
  const finder = new FakeMatchFinder(harness.file);
  const find = new FindNext(harness.context, finder, new OriginalLines(harness.session));
  const start = (from: [number, number], until: [number, number], requestId = 1): void =>
    find.start({ ...word, from: at(...from), until: at(...until) }, requestId);
  const answers = () => eventsOf(harness.posted, "nextMatch");
  const ask = async (from: [number, number], until: [number, number]) => {
    start(from, until);
    await harness.session.find?.done;
    return last(answers())?.match;
  };
  return { ...harness, finder, find, start, answers, ask };
}

describe("FindNext", () => {
  it("finds the next match in the file, past the end and back from the start", async () => {
    const { ask, finder } = await finding(["foo x", "foobar", "a foo", "foo"]);
    expect(await ask([0, 3], [0, 0])).toEqual({ line: 2, col: 2, length: 3 });
    expect(await ask([3, 3], [2, 2])).toEqual({ line: 0, col: 0, length: 3 });
    expect(finder.spans.slice(-2)).toEqual([
      { from: at(3, 3), until: null },
      { from: at(0, 0), until: at(2, 2) },
    ]);
    expect(await ask([3, 3], [0, 0])).toBeNull();
    expect(await ask([0, 1], [2, 2])).toBeNull();
    expect(await ask([0, 1], [2, 3])).toEqual({ line: 2, col: 2, length: 3 });
  });

  it("passes over a deleted line, and a line edited away from the match", async () => {
    const { ask, session } = await finding(["foo", "foo", "x", "foo !"]);
    session.overlay.deletions.add(0);
    session.overlay.setLine(1, "bar");
    session.overlay.changed();
    expect(await ask([1, 0], [1, 0])).toEqual({ line: 2, col: 0, length: 3 });
    session.overlay.setLine(1, "foo, edited");
    expect(await ask([0, 0], [2, 0])).toEqual({ line: 0, col: 0, length: 3 });
  });

  it("numbers the match as the webview shows the lines, added ones included", async () => {
    const { ask, session } = await finding(["x", "foo", "x", "foo"]);
    session.overlay.insertions.set(1, ["new", "new"]);
    session.overlay.changed();
    expect(await ask([0, 1], [0, 0])).toEqual({ line: 3, col: 0, length: 3 });
    // From an added line, the search starts on the original line after it.
    expect(await ask([2, 1], [0, 0])).toEqual({ line: 3, col: 0, length: 3 });
    expect(await ask([3, 1], [0, 0])).toEqual({ line: 5, col: 0, length: 3 });
  });

  it("passes over a line too long to be shown whole", async () => {
    const { ask, file } = await finding(["foo and more", "foo"]);
    file.maxLine = 5;
    expect(await ask([1, 3], [1, 0])).toBeNull();
  });

  it("leaves a line too long to be shown, or a run of deleted lines, in one step", async () => {
    const { ask, file, finder, session } = await finding(["foo foo foo", "x", "foo", "foo", "foo", "foo"]);
    file.maxLine = 5;
    expect(await ask([0, 0], [0, 0])).toEqual({ line: 2, col: 0, length: 3 });
    expect(finder.spans.map((span) => span.from)).toEqual([at(0, 0), at(1, 0)]);
    session.overlay.deletions.addRange(2, 5);
    session.overlay.changed();
    expect(await ask([1, 0], [1, 0])).toEqual({ line: 2, col: 0, length: 3 });
    expect(finder.spans.slice(2).map((span) => span.from)).toEqual([at(1, 0), at(5, 0)]);
  });

  it("answers no match once stopped, and only the newest search answers", async () => {
    const { finder, find, start, answers, session } = await finding(["foo", "foo"]);
    let resume = (): void => undefined;
    finder.hold = new Promise((resolve) => (resume = resolve));
    start([0, 3], [0, 0], 1);
    find.cancel();
    await session.find?.done;
    expect(answers()).toEqual([{ type: "nextMatch", requestId: 1, match: null }]);
    start([0, 3], [0, 0], 2);
    start([0, 3], [0, 0], 3);
    resume();
    await session.find?.done;
    expect(answers().slice(1)).toEqual([{ type: "nextMatch", requestId: 3, match: { line: 1, col: 0, length: 3 } }]);
  });

  it("says why it failed, and answers no match", async () => {
    const { finder, ask, posted } = await finding(["foo"]);
    finder.failure = new Error("disk gone");
    expect(await ask([0, 3], [0, 0])).toBeNull();
    expect(eventsOf(posted, "error")).toEqual([{ type: "error", message: "Search failed: disk gone" }]);
  });

  it("waits for the edits sent before it and for the file, unless stopped", async () => {
    const { start, find, answers, session } = await finding(["foo", "foo"]);
    let applied = (): void => undefined;
    void session.queue.runEdit(() => new Promise<void>((resolve) => (applied = resolve)));
    start([0, 3], [0, 0], 1);
    await Promise.resolve();
    expect(answers()).toEqual([]);
    applied();
    await session.find?.done;
    expect(answers()).toHaveLength(1);
    session.gate.close();
    start([0, 3], [0, 0], 2);
    find.cancel();
    await session.find?.done;
    expect(last(answers())).toEqual({ type: "nextMatch", requestId: 2, match: null });
    session.gate.open();
  });

  it("gives the file back to a save without waiting for it", async () => {
    const { useCases, matchFinder, files, session, posted, router } = await wiredSession(["foo", "foo"]);
    matchFinder.hold = new Promise(() => undefined);
    await router.dispatch({ type: "findNext", requestId: 4, ...word, fromLine: 0, fromCol: 3, untilLine: 0, untilCol: 0 });
    await session.queue.run(() => files.release());
    expect(eventsOf(posted, "nextMatch")).toEqual([{ type: "nextMatch", requestId: 4, match: null }]);
    await files.reacquire();
    matchFinder.hold = undefined;
    useCases.findNext.start({ ...word, from: at(0, 3), until: at(0, 0) }, 5);
    await session.find?.done;
    expect(last(eventsOf(posted, "nextMatch"))).toEqual({ type: "nextMatch", requestId: 5, match: { line: 1, col: 0, length: 3 } });
  });

  it("never holds up a save that stops it, even waiting behind an edit", async () => {
    const { files, session, posted, router } = await wiredSession(["foo", "foo"]);
    let go = (): void => undefined;
    const ready = new Promise<void>((resolve) => (go = resolve));
    const saving = session.queue.run(async () => {
      await ready;
      await files.release();
      await files.reacquire();
    });
    void session.queue.runEdit(async () => undefined);
    await router.dispatch({ type: "findNext", requestId: 6, ...word, fromLine: 0, fromCol: 3, untilLine: 0, untilCol: 0 });
    go();
    await saving;
    await session.find?.done;
    expect(eventsOf(posted, "nextMatch")).toEqual([{ type: "nextMatch", requestId: 6, match: null }]);
  });
});

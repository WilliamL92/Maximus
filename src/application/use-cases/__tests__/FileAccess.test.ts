import { describe, expect, it } from "vitest";
import { HitCounts } from "../../../domain/search/HitCounts";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };

describe("FileAccess", () => {
  it("gives every handle back for a rename, then restarts the search it cut short", async () => {
    const { session, file, posted, searchEngine, files, useCases } = await wiredSession(["a", "b"]);
    let finish = (): void => undefined;
    searchEngine.run = (_listener, abort) =>
      new Promise<void>((resolve, reject) => {
        finish = resolve;
        abort.onAbort(() => reject(new Error("stopped")));
      });
    useCases.runSearch.start(query, 7);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const interrupted = await files.release();
    expect([session.gate.closed, session.reader, interrupted?.requestId]).toEqual([true, undefined, 7]);
    searchEngine.run = undefined;
    await files.reacquire(interrupted);
    await session.search?.done;
    finish();
    expect([session.gate.closed, file.opened]).toEqual([false, 2]);
    expect(eventsOf(posted, "searchDone")).toEqual([{ type: "searchDone", requestId: 7, totalHits: 1 }]);
  });

  it("counts a finished search again once the file changed, but not one the webview dropped", async () => {
    const { session, file, posted, files, useCases } = await wiredSession(["a", "b"]);
    useCases.runSearch.start(query, 3);
    await session.search?.done;
    file.lines = ["a", "a"];
    await files.searchAgain();
    await session.search?.done;
    await files.reacquire(await files.release());
    await session.search?.done;
    session.cancelSearch();
    expect(await files.release()).toBeUndefined();
    expect(eventsOf(posted, "searchDone").map((event) => [event.requestId, event.totalHits])).toEqual([
      [3, 1],
      [3, 2],
      [3, 2],
    ]);
  });

  it("stays usable when the file cannot be opened again", async () => {
    const { session, file, files } = await wiredSession(["a"]);
    await files.release();
    file.failOpen = true;
    await files.reacquire();
    expect([session.gate.closed, session.reader]).toEqual([false, undefined]);
  });

  it("reads the file again from disk, moving the revision and the line numbering", async () => {
    const { session, file, files } = await wiredSession(["a"]);
    session.hitCounts = new HitCounts(new Float64Array(1), 0);
    file.lines = ["a", "b", "c"];
    await files.reloadIndex();
    expect([session.index.totalLines, session.rev, session.lineEpoch, session.hitCounts]).toEqual([3, 1, 1, undefined]);
  });

  it("keeps the identity of the latest look at the file", async () => {
    const { session, file, files } = await wiredSession(["a"]);
    const first = files.refreshIdentity();
    file.lines = ["changed"];
    const second = files.refreshIdentity();
    await Promise.all([first, second]);
    expect(session.identity?.digest).toBe("changed");
  });
});

import { describe, expect, it } from "vitest";
import { HitStore } from "../../../domain/search/HitStore";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const query = { query: "a", isRegex: false, caseSensitive: false, wholeWord: false };

describe("FileAccess", () => {
  it("gives every handle back for a rename, then restarts the search it cut short", async () => {
    const { session, file, posted, searchEngine, files, useCases } = await wiredSession(["a", "b"]);
    let release = (): void => undefined;
    searchEngine.run = (_listener, abort) =>
      new Promise<HitStore>((resolve, reject) => {
        release = () => resolve(new HitStore());
        abort.onAbort(() => reject(new Error("stopped")));
      });
    useCases.runSearch.start(query, 7);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const interrupted = await files.release();
    expect([session.gate.closed, session.reader, interrupted?.requestId]).toEqual([true, undefined, 7]);
    searchEngine.run = undefined;
    await files.reacquire(interrupted);
    await session.search?.done;
    release();
    expect([session.gate.closed, file.opened]).toEqual([false, 2]);
    expect(eventsOf(posted, "searchDone")).toEqual([{ type: "searchDone", requestId: 7, totalHits: 1, truncated: false }]);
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
    session.hits = new HitStore();
    file.lines = ["a", "b", "c"];
    await files.reloadIndex();
    expect([session.index.totalLines, session.rev, session.lineEpoch, session.hits]).toEqual([3, 1, 1, undefined]);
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

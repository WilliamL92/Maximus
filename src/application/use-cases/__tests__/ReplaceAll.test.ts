import { describe, expect, it } from "vitest";
import { eventsOf, last } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const query = { query: "foo", replacement: "baz", isRegex: false, caseSensitive: false, wholeWord: false };

function errno(code: string): Error {
  return Object.assign(new Error(`${code}: system message\n    at stack`), { code });
}

describe("ReplaceAll", () => {
  it("asks first, then rewrites the file and hands its new index over", async () => {
    const harness = await wiredSession(["foo bar", "foo"]);
    const { session, file, posted, asked, replaceEngine, useCases } = harness;
    harness.settings.durable = true;
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    expect(asked).toEqual(["foo"]);
    expect(file.lines).toEqual(["baz bar", "baz"]);
    expect(posted[0]).toEqual({ type: "replaceProgress", bytesProcessed: 0, totalBytes: 12, replacements: 0 });
    expect(eventsOf(posted, "replaceDone")).toEqual([{ type: "replaceDone", replacements: 2, totalLines: 2, totalBytes: 12, rev: 1, seen: 0 }]);
    expect([session.overlayEpoch, session.lineEpoch, session.gate.closed, file.opened]).toEqual([1, 0, false, 2]);
    expect([replaceEngine.hooks[0].durable, replaceEngine.hooks[0].abort]).toEqual([true, session.lifetime]);
  });

  it("moves the line epoch when the line count changed", async () => {
    const { session, useCases } = await wiredSession(["foo", "x"]);
    await useCases.replaceAll.confirmThenRun({ ...query, replacement: "a\nb" }, "replaceAll");
    expect([session.index.totalLines, session.lineEpoch]).toEqual([3, 1]);
  });

  it("leaves the file and the revision alone when nothing matches", async () => {
    const { session, file, posted, useCases } = await wiredSession(["bar"]);
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    expect(eventsOf(posted, "replaceDone")).toEqual([{ type: "replaceDone", replacements: 0, totalLines: 1, totalBytes: 4, rev: 0, seen: 0 }]);
    expect([session.rev, file.mtimeMs, file.opened]).toEqual([0, 1000, 1]);
  });

  it("does nothing the user did not confirm, nor on a malformed message", async () => {
    const { posted, answers, replaceEngine, useCases } = await wiredSession(["foo"]);
    answers.confirm = false;
    await useCases.replaceAll.confirmThenRun(query, "replaceAll");
    await useCases.replaceAll.confirmThenRun(null, "confirmReplaceAll");
    await useCases.replaceAll.confirmThenRun(null, "replaceAll");
    expect(posted).toEqual([
      { type: "replaceCancelled" },
      { type: "replaceCancelled" },
      { type: "replaceError", message: "Invalid query or replacement." },
    ]);
    expect(replaceEngine.hooks).toEqual([]);
  });

  it("refuses to run over unsaved edits, or for a closed document", async () => {
    const { session, posted, replaceEngine, useCases } = await wiredSession(["foo"]);
    session.overlay.setLine(0, "edited");
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    expect(posted).toEqual([{ type: "replaceError", message: "Save your pending changes (Ctrl+S) before running Replace All." }]);
    session.dispose();
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    expect(last(posted)).toEqual({ type: "replaceCancelled" });
    expect(replaceEngine.hooks).toEqual([]);
  });

  it("says why a rewrite failed, in plain words, and reopens the file", async () => {
    const { session, file, posted, replaceEngine, useCases } = await wiredSession(["foo"]);
    replaceEngine.commitFailure = errno("ENOSPC");
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    replaceEngine.commitFailure = undefined;
    replaceEngine.failure = errno("EACCES");
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    expect(eventsOf(posted, "replaceError").map((event) => event.message)).toEqual([
      "Not enough free disk space to write the file (ENOSPC). The original file is unchanged.",
      "Permission denied: the file or its folder is read-only (EACCES).",
    ]);
    expect([file.lines, session.gate.closed, session.reader?.closed, file.opened]).toEqual([["foo"], false, false, 2]);
  });

  it("lets go of the file when the document closes while it reopens", async () => {
    const { session, file, useCases } = await wiredSession(["foo"]);
    file.onOpen = () => session.dispose();
    await useCases.replaceAll.confirmThenRun(query, "confirmReplaceAll");
    expect([file.lines, session.reader, file.opened, file.closed]).toEqual([["baz"], undefined, 2, 2]);
  });
});

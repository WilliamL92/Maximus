import { describe, expect, it } from "vitest";
import { InvalidRegexError } from "../../../domain/search/matcher";
import { openSession, translator } from "../../__tests__/fakes";
import { describeError } from "../../use-cases/describe-error";

describe("DocumentSession", () => {
  it("posts to the webview only while one shows the file", async () => {
    const { session, posted } = await openSession(["a"]);
    session.post({ type: "dirty", dirty: true });
    session.channel = undefined;
    session.post({ type: "dirty", dirty: false });
    expect(posted).toEqual([{ type: "dirty", dirty: true }]);
  });

  it("raises the running search's abort flag", async () => {
    const { session } = await openSession(["a"]);
    session.cancelSearch();
    const abort = { aborted: false };
    session.searchAbort = abort;
    session.cancelSearch();
    expect(abort.aborted).toBe(true);
  });

  it("reads original lines while its reader is open", async () => {
    const { session } = await openSession(["zero", "one"]);
    expect(await session.readOriginalLine(1)).toBe("one");
    expect(await session.readOriginalLine(5)).toBe("");
    await session.closeReader();
    expect(await session.readOriginalLine(0)).toBe("");
  });

  it("forgets its reader even when closing it fails", async () => {
    const { session, readers } = await openSession(["a"]);
    readers.failClose = true;
    await session.closeReader();
    await session.closeReader();
    expect(session.reader).toBeUndefined();
    expect(readers.closed).toBe(1);
  });

  it("counts no lines before indexing and closes on dispose", async () => {
    const { session, readers } = await openSession([]);
    session.index.totalLines = 0;
    expect(session.originalTotal()).toBe(0);
    readers.failClose = true;
    session.dispose();
    await Promise.resolve();
    expect(readers.closed).toBe(1);
  });
});

describe("describeError", () => {
  it("translates our errors and trims the system's", () => {
    expect(describeError(new InvalidRegexError("bad group"), translator)).toBe("Invalid regex: bad group");
    expect(describeError(new Error("EBUSY: locked\n  at x"), translator)).toBe("EBUSY: locked");
    expect(describeError(undefined, translator)).toBe("Unknown error");
  });
});

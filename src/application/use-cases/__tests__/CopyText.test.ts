import { describe, expect, it } from "vitest";
import { lineEnd, maxClipboardLength } from "../../../protocol/clipboard";
import { eventsOf } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

const span = (fromLine: number, fromCol: number, toLine: number, toCol: number) => ({ fromLine, fromCol, toLine, toCol });
const line = (at: number) => span(at, 0, at, lineEnd);

describe("CopyText", () => {
  it("copies the text as the webview shows it, after the edits sent before", async () => {
    const { posted, useCases, clipboard } = await wiredSession(["alpha", "beta", "gamma"]);
    const edit = useCases.editLine.execute({ line: 1, content: "BETA", prev: "beta" }, 0);
    await useCases.copyText.execute({ spans: [span(0, 2, 1, 2)], wholeLines: false }, 0, 7);
    await edit;
    expect(clipboard).toEqual(["pha\nBE"]);
    expect(eventsOf(posted, "copied")).toEqual([{ type: "copied", requestId: 7, outcome: "copied" }]);
  });

  it("ends whole lines with a line feed, and joins selections with one", async () => {
    const { useCases, clipboard } = await wiredSession(["alpha", "beta", "gamma"]);
    await useCases.copyText.execute({ spans: [line(0), line(2)], wholeLines: true }, 0, 1);
    await useCases.copyText.execute({ spans: [span(0, 1, 0, 3), span(2, 0, 2, 9)], wholeLines: false }, 0, 2);
    await useCases.copyText.execute({ spans: [span(5, 0, 9, 0)], wholeLines: false }, 0, 3);
    expect(clipboard).toEqual(["alpha\ngamma\n", "lp\ngamma", ""]);
  });

  it("refuses text past the cut of a long line, but copies the part shown", async () => {
    const { posted, useCases, clipboard, file } = await wiredSession(["abcdef", "x"]);
    file.maxLine = 3;
    await useCases.copyText.execute({ spans: [span(0, 1, 1, 1)], wholeLines: false }, 0, 1);
    await useCases.copyText.execute({ spans: [span(0, 1, 0, 3)], wholeLines: false }, 0, 2);
    expect(clipboard).toEqual(["bc"]);
    expect(eventsOf(posted, "copied").map((event) => event.outcome)).toEqual(["cutLine", "copied"]);
  });

  it("refuses more than the clipboard limit, before reading the rest of the file", async () => {
    const long = "x".repeat(1024 * 1024);
    const { posted, useCases, clipboard } = await wiredSession([long, long, long, long, long, long]);
    await useCases.copyText.execute({ spans: [span(0, 0, 5, 0)], wholeLines: false }, 0, 1);
    await useCases.copyText.execute({ spans: [line(0), line(1), line(2), line(3)], wholeLines: true }, 0, 2);
    await useCases.copyText.execute({ spans: [line(0), line(1), line(2), span(3, 0, 3, long.length - 4)], wholeLines: true }, 0, 3);
    expect(clipboard.map((text) => text.length)).toEqual([maxClipboardLength]);
    expect(eventsOf(posted, "copied").map((event) => event.outcome)).toEqual(["tooLarge", "tooLarge", "copied"]);
  });

  it("copies nothing for lines the webview saw before a change made here", async () => {
    const { posted, session, useCases, clipboard } = await wiredSession(["a"]);
    session.rev = 2;
    await useCases.copyText.execute({ spans: [line(0)], wholeLines: true }, 1, 4);
    expect(clipboard).toEqual([]);
    expect(posted).toEqual([{ type: "copied", requestId: 4, outcome: "stale" }]);
  });

  it("answers nothing once the document is closed", async () => {
    const { posted, session, useCases } = await wiredSession(["a"]);
    session.dispose();
    await useCases.copyText.execute({ spans: [line(0)], wholeLines: true }, 0, 1);
    expect(posted).toEqual([]);
  });
});

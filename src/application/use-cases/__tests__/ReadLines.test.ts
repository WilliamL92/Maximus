import { describe, expect, it } from "vitest";
import { last } from "../../__tests__/fakes";
import { wiredSession } from "../../__tests__/wired-session";

describe("ReadLines", () => {
  it("serves the lines shown, edits applied, with the line count", async () => {
    const { session, posted, useCases } = await wiredSession(["a", "b", "c"]);
    session.overlay.setLine(1, "B");
    session.overlay.insertions.set(2, ["new"]);
    session.overlay.changed();
    await useCases.readLines.execute(0, 10, 4);
    expect(posted).toEqual([{ type: "lines", requestId: 4, start: 0, lines: ["a", "B", "new", "c"], totalLines: 4 }]);
  });

  it("waits for the edits sent before, and for the file to be back", async () => {
    const { session, posted, useCases } = await wiredSession(["a"]);
    const edit = useCases.editLine.execute({ line: 0, content: "A" }, 0);
    session.gate.close();
    const read = useCases.readLines.execute(0, 1, 1);
    await edit;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(posted.filter((event) => event.type === "lines")).toEqual([]);
    session.gate.open();
    await read;
    expect(last(posted)).toEqual({ type: "lines", requestId: 1, start: 0, lines: ["A"], totalLines: 1 });
  });

  it("reads again once a reader closed under it is back", async () => {
    const { session, posted, files, useCases } = await wiredSession(["a"]);
    const reader = session.reader;
    if (!reader) throw new Error("reader expected");
    await reader.close();
    const read = useCases.readLines.execute(0, 1, 2);
    await files.release();
    await files.reacquire();
    await read;
    expect(last(posted)).toEqual({ type: "lines", requestId: 2, start: 0, lines: ["a"], totalLines: 1 });
  });

  it("answers nothing without a file, and fails on a real read error", async () => {
    const { session, posted, useCases } = await wiredSession(["a"]);
    const reader = session.reader;
    if (!reader) throw new Error("reader expected");
    session.reader = { ...reader, closed: false, readLines: async () => Promise.reject(new Error("EIO")) };
    await expect(useCases.readLines.execute(0, 1, 1)).rejects.toThrow("EIO");
    session.reader = undefined;
    await useCases.readLines.execute(0, 1, 2);
    expect(posted).toEqual([]);
  });
});

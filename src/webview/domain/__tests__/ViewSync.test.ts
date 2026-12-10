import { describe, expect, it } from "vitest";
import { ViewSync } from "../ViewSync";

describe("ViewSync", () => {
  it("lets an answer overwrite an edited line only when asked for after the edit", () => {
    const sync = new ViewSync();
    expect(sync.allows(4, 1)).toBe(true);
    sync.guard(4, 7);
    expect([sync.allows(4, 6), sync.allows(4, 7), sync.allows(5, 1)]).toEqual([false, true, true]);
    sync.renumber();
    expect([sync.epoch, sync.allows(4, 6)]).toEqual([1, true]);
  });

  it("adopts only a whole revision", () => {
    const sync = new ViewSync();
    sync.adopt(3);
    sync.adopt("4");
    sync.adopt(2.5);
    sync.adopt(undefined);
    expect(sync.rev).toBe(3);
  });

  it("knows when the host saw every edit sent", () => {
    const sync = new ViewSync();
    sync.editsSent = 2;
    expect([sync.sawAll(2), sync.sawAll(1), sync.sawAll("2"), sync.sawAll(undefined)]).toEqual([true, false, false, false]);
  });

  it("starts over from the host's counts", () => {
    const sync = new ViewSync();
    sync.rangeReplyWanted = 5;
    sync.restart(7, 3);
    expect([sync.rev, sync.editsSent, sync.rangeReplyWanted]).toEqual([7, 3, 0]);
    sync.restart(null, "x");
    expect([sync.rev, sync.editsSent]).toEqual([0, 0]);
  });
});

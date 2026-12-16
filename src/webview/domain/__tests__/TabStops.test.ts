import { describe, expect, it } from "vitest";
import { TabStops } from "../TabStops";

describe("TabStops", () => {
  it("puts the character after a tab on the next tab stop", () => {
    const tabs = new TabStops();
    expect([0, 1, 2, 3, 4, 5, 6, 8].map((col) => tabs.cellOf("a\tbc\td", col))).toEqual([0, 1, 4, 5, 6, 8, 9, 11]);
    expect([tabs.cellOf(undefined, 7), tabs.cellOf("abc", 2), tabs.cellOf("ab\t", 2)]).toEqual([7, 2, 2]);
  });

  it("finds the column nearest a cell, a tab counted whole", () => {
    const tabs = new TabStops();
    expect([0.4, 0.6, 2.4, 2.6, 4.4, 4.6, 7].map((cell) => tabs.colAt("a\tb", cell))).toEqual([0, 1, 1, 2, 2, 3, 5]);
    expect([tabs.colAt(undefined, 2.6), tabs.colAt("abc", -1)]).toEqual([3, 0]);
  });

  it("follows the tab size", () => {
    const tabs = new TabStops();
    tabs.size = 8;
    expect([tabs.cellOf("\tx", 1), tabs.colAt("\tx", 8.2)]).toEqual([8, 1]);
    tabs.size = 1;
    expect([tabs.cellOf("\t\tx", 2), tabs.colAt("\t\tx", 2.2)]).toEqual([2, 2]);
  });
});

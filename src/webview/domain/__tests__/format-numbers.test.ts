import { describe, expect, it } from "vitest";
import { clampPercent, megabytes, percentOf } from "../format-numbers";
import { RequestIds } from "../RequestIds";

describe("number formats", () => {
  it("computes a percentage, 0 for an unknown total", () => {
    expect(percentOf(1, 4)).toBe(25);
    expect(percentOf(5, 0)).toBe(0);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(-3)).toBe(0);
  });

  it("shows megabytes with one decimal", () => {
    expect(megabytes(1.25 * 1024 * 1024)).toBe("1.3");
  });
});

describe("RequestIds", () => {
  it("counts from 1", () => {
    const ids = new RequestIds();
    expect([ids.next(), ids.next()]).toEqual([1, 2]);
  });
});

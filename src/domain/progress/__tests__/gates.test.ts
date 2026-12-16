import { describe, expect, it } from "vitest";
import { IntervalGate } from "../IntervalGate";
import { PermilleGate } from "../PermilleGate";
import { SegmentProgress } from "../SegmentProgress";

describe("PermilleGate", () => {
  it("passes each new per mille once, and completion always", () => {
    const gate = new PermilleGate();
    expect([0, 0, 999, 1000, 1999, 2000].map((done) => gate.pass(done, 1_000_000))).toEqual([true, false, false, true, false, true]);
    expect([999_999, 1_000_000, 1_000_000].map((done) => gate.pass(done, 1_000_000))).toEqual([true, true, true]);
  });

  it("treats an empty total as zero per mille", () => {
    const gate = new PermilleGate();
    expect(gate.pass(0, 0)).toBe(true);
    expect(gate.pass(0, 0)).toBe(true);
  });
});

describe("IntervalGate", () => {
  it("passes at most once per interval", () => {
    const gate = new IntervalGate(80);
    expect(gate.pass(1000)).toBe(true);
    expect(gate.pass(1079)).toBe(false);
    expect(gate.pass(1080)).toBe(true);
  });
});

describe("SegmentProgress", () => {
  it("sums the segments, each clamped to its length", () => {
    const progress = new SegmentProgress([10, 20], 30);
    progress.update(0, 50);
    progress.update(1, -3);
    expect(progress.bytesDone()).toBe(10);
    progress.complete(1);
    expect(progress.bytesDone()).toBe(30);
  });
});

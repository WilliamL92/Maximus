import { describe, expect, it } from "vitest";
import { ScrollGeometry } from "../ScrollGeometry";

describe("ScrollGeometry", () => {
  it("maps scrollTop one to one below the spacer cap", () => {
    const geometry = new ScrollGeometry();
    expect(geometry.resize(1000)).toBe(18_000);
    expect(geometry.scale).toBe(1);
    expect(geometry.endSnapPx()).toBe(1);
    expect(geometry.virtualTop(500, 200)).toBe(500);
    expect(geometry.realTop(500, 200)).toBe(500);
  });

  it("has a scale of 1 for an empty file", () => {
    const geometry = new ScrollGeometry();
    expect(geometry.resize(0)).toBe(0);
    expect(geometry.scale).toBe(1);
  });

  it("compresses the spacer past 30 M px", () => {
    const geometry = new ScrollGeometry();
    expect(geometry.resize(10_000_000)).toBe(30_000_000);
    expect(geometry.scale).toBeCloseTo(30 / 180);
    expect(geometry.endSnapPx()).toBe(3);
  });

  it("maps a compressed scrollTop onto the virtual height and back", () => {
    const geometry = new ScrollGeometry();
    geometry.resize(10_000_000);
    const clientHeight = 1000;
    const half = (30_000_000 - clientHeight) / 2;
    const virtualTop = geometry.virtualTop(half, clientHeight);
    expect(virtualTop).toBeCloseTo((180_000_000 - clientHeight) / 2);
    expect(geometry.realTop(virtualTop, clientHeight)).toBeCloseTo(half);
  });

  it("snaps to the virtual bottom a few pixels short of the real one", () => {
    const geometry = new ScrollGeometry();
    geometry.resize(10_000_000);
    const maxScroll = 30_000_000 - 1000;
    expect(geometry.virtualTop(maxScroll - 2, 1000)).toBe(180_000_000 - 1000);
  });

  it("reads 0 when the compressed spacer does not scroll", () => {
    const geometry = new ScrollGeometry();
    geometry.resize(10_000_000);
    expect(geometry.virtualTop(10, 40_000_000)).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { Frame, ViewSample } from "../Frame";
import { ScrollGeometry } from "../ScrollGeometry";
import { ViewAnchors } from "../ViewAnchors";

const buffer = 2;

function setup(totalLines: number) {
  const geometry = new ScrollGeometry();
  geometry.resize(totalLines);
  return { geometry, frame: new Frame(geometry, buffer), anchors: new ViewAnchors() };
}

function sample(scrollTop: number, totalLines: number, clientHeight = 180): ViewSample {
  return { scrollTop, clientHeight, scrollHeight: Math.max(clientHeight, Math.min(totalLines * 18, 30_000_000)) };
}

const read = (value: number) => () => value;

describe("Frame", () => {
  it("draws the rows under scrollTop and a buffer around them", () => {
    const { frame, anchors } = setup(100);
    const view = sample(180, 100);
    frame.layout(view, anchors, 100);
    expect([frame.start, frame.end]).toEqual([8, 22]);
    expect(frame.offset(view, anchors, 100, read(180))).toBe(8 * 18);
  });

  it("keeps a short file at the top", () => {
    const { frame, anchors } = setup(3);
    const view = sample(0, 3);
    frame.layout(view, anchors, 3);
    expect([frame.start, frame.end]).toEqual([0, 3]);
    expect(frame.offset(view, anchors, 3, read(0))).toBe(0);
  });

  it("aligns the last line to the bottom at the end of the file", () => {
    const { frame, anchors } = setup(100);
    const view = sample(1620, 100);
    frame.layout(view, anchors, 100);
    expect([frame.start, frame.end]).toEqual([88, 100]);
    expect(frame.offset(view, anchors, 100, read(1620))).toBe(1620 + 162 - 11 * 18);
  });

  it("centers the anchor line", () => {
    const { frame, anchors } = setup(100);
    anchors.anchorLine = 50;
    const view = sample(0, 100);
    frame.layout(view, anchors, 100);
    expect([frame.start, frame.end]).toEqual([43, 57]);
    expect(frame.offset(view, anchors, 100, read(0))).toBe(81 - 7 * 18);
  });

  it("keeps an anchor near the top on the first line", () => {
    const { frame, anchors } = setup(100);
    anchors.anchorLine = 2;
    const view = sample(0, 100);
    frame.layout(view, anchors, 100);
    expect(frame.start).toBe(0);
    expect(frame.offset(view, anchors, 100, read(0))).toBe(0);
  });

  it("turns an anchor near the end into the end of the file", () => {
    const { frame, anchors } = setup(100);
    anchors.anchorLine = 98;
    const view = sample(0, 100);
    frame.layout(view, anchors, 100);
    expect([frame.start, frame.end]).toEqual([88, 100]);
    expect(frame.offset(view, anchors, 100, read(0))).toBe(162 - 11 * 18);
  });

  it("pins the top anchor line at the top", () => {
    const { frame, anchors } = setup(100);
    anchors.topAnchorLine = 30;
    const view = sample(500, 100);
    frame.layout(view, anchors, 100);
    expect([frame.start, frame.end]).toEqual([28, 42]);
    expect(frame.offset(view, anchors, 100, read(500))).toBe(500 - 2 * 18);
  });

  it("lets a top anchor past the last page end the file", () => {
    const { frame, anchors } = setup(100);
    anchors.topAnchorLine = 95;
    const view = sample(0, 100);
    frame.layout(view, anchors, 100);
    expect(frame.end).toBe(100);
    expect(frame.offset(view, anchors, 100, read(0))).toBe(162 - 11 * 18);
  });

  it("snaps the first visible line to the top in a compressed scrollbar", () => {
    const totalLines = 10_000_000;
    const { frame, anchors } = setup(totalLines);
    const view = sample(1_000_000, totalLines);
    frame.layout(view, anchors, totalLines);
    expect(frame.end - frame.start).toBe(14);
    expect(frame.offset(view, anchors, totalLines, read(0))).toBe(1_000_000 - buffer * 18);
  });

  it("shows the first line at the top of a compressed scrollbar", () => {
    const totalLines = 40_000_000;
    const { frame, anchors } = setup(totalLines);
    const view = sample(0, totalLines);
    frame.layout(view, anchors, totalLines);
    expect(frame.start).toBe(0);
    expect(frame.offset(view, anchors, totalLines, read(0))).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { SavedState } from "../SavedState";

/** One save, answered and acknowledged by VS Code. */
function save(state: SavedState): void {
  state.saveCalls++;
  state.saveResolved();
  state.saveSettled(state.saveCalls, true);
}

describe("SavedState", () => {
  it("needs no flag while VS Code shows the edits itself", () => {
    const state = new SavedState();
    expect(state.needsFlag(false)).toBe(false);
    state.edited();
    expect(state.needsFlag(true)).toBe(false);
  });

  it("flags edits made after save, undo, type: VS Code is back on its saved place", () => {
    const state = new SavedState();
    state.edited();
    save(state);
    state.moved(-1);
    state.edited();
    expect(state.needsFlag(true)).toBe(true);
    expect(state.needsFlag(true)).toBe(false);
    save(state);
    expect(state.needsFlag(false)).toBe(false);
  });

  it("flags edits once a save could not be made sure of", () => {
    const state = new SavedState();
    state.edited();
    state.saveCalls++;
    state.saveResolved();
    state.saveSettled(state.saveCalls, false);
    state.edited();
    expect(state.needsFlag(true)).toBe(true);
  });

  it("counts every place a superseded save may have left as saved", () => {
    const state = new SavedState();
    state.edited();
    state.saveCalls = 2;
    state.saveResolved();
    state.moved(1);
    state.saveSettled(1, true);
    state.moved(-1);
    expect(state.needsFlag(true)).toBe(true);
    state.saveSettled(2, true);
  });

  it("keeps a document opened from a backup modified until saved or reverted", () => {
    const state = new SavedState();
    state.fromBackup = true;
    expect(state.needsFlag(true)).toBe(false);
    state.reverted();
    expect(state.needsFlag(true)).toBe(true);
  });

  it("returns to the saved place on revert, unsure when edits were in flight", () => {
    const state = new SavedState();
    state.edited();
    save(state);
    state.edited();
    state.confirmedUpTo(2);
    state.confirmedUpTo(1);
    state.reverted();
    state.edited();
    expect(state.needsFlag(true)).toBe(false);
    state.edited();
    state.reverted();
    expect(state.needsFlag(true)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";
import { HostEvent } from "../../../protocol/HostEvent";
import { GoToLineCommand } from "../GoToLineCommand";

/** A panel whose active state a test switches, as VS Code would. */
function fakePanel(active: boolean) {
  const viewState: Array<() => void> = [];
  const disposed: Array<() => void> = [];
  const state = { active, revealed: 0 };
  const panel = {
    get active() {
      return state.active;
    },
    reveal: () => void state.revealed++,
    onDidChangeViewState: (listener: () => void) => (viewState.push(listener), { dispose: () => undefined }),
    onDidDispose: (listener: () => void) => (disposed.push(listener), { dispose: () => undefined }),
  } as unknown as vscode.WebviewPanel;
  const posted: HostEvent[] = [];
  const channel = { post: (event: HostEvent) => void posted.push(event) };
  const turn = (to: boolean) => {
    state.active = to;
    viewState.forEach((listener) => listener());
  };
  return { panel, channel, posted, state, turn, dispose: () => disposed.forEach((listener) => listener()) };
}

describe("GoToLineCommand", () => {
  it("opens the bar of the Maximus editor made active last, and gives it the keys", () => {
    const command = new GoToLineCommand();
    const first = fakePanel(true);
    const second = fakePanel(false);
    command.follow(first.panel, first.channel);
    command.follow(second.panel, second.channel);
    command.run();
    expect([first.posted, first.state.revealed, second.posted]).toEqual([[{ type: "openGoto" }], 1, []]);
    first.turn(false);
    second.turn(true);
    command.run();
    expect([first.posted.length, second.posted]).toEqual([1, [{ type: "openGoto" }]]);
  });

  it("does nothing once that editor is closed", () => {
    const command = new GoToLineCommand();
    const shown = fakePanel(true);
    command.follow(shown.panel, shown.channel);
    shown.dispose();
    command.run();
    expect([shown.posted, shown.state.revealed]).toEqual([[], 0]);
  });
});

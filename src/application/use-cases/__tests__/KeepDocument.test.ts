import { describe, expect, it } from "vitest";
import { EditOverlay } from "../../../domain/overlay/EditOverlay";
import { openSession } from "../../__tests__/fakes";
import { KeepDocument, KeepPorts } from "../KeepDocument";

function portsOf(saveRun: () => Promise<void> = async () => undefined) {
  const copies: Array<[string, string, EditOverlay]> = [];
  const written = new Map<string, string>();
  const ports: KeepPorts = {
    copier: { copyWithEdits: async (source, destination, overlay) => void copies.push([source, destination, overlay]) },
    backups: {
      write: async (destination, content) => void written.set(destination, content),
      remove: async (destination) => void written.delete(destination),
    },
    saveCommand: { run: saveRun },
  };
  return { ports, copies, written };
}

describe("KeepDocument", () => {
  it("copies the file with its edits for Save As", async () => {
    const { session, context } = await openSession(["a"]);
    const { ports, copies } = portsOf();
    await new KeepDocument(context, ports).saveAs("/elsewhere/copy.log");
    expect(copies).toEqual([["/files/sample.log", "/elsewhere/copy.log", session.overlay]]);
  });

  it("backs up the edits and knows how to delete the backup", async () => {
    const { session, context } = await openSession(["a"]);
    session.overlay.setLine(0, "x");
    const { ports, written } = portsOf();
    const remove = await new KeepDocument(context, ports).backup("/backups/1");
    expect(JSON.parse(written.get("/backups/1") ?? "null")).toEqual({ patches: [[0, "x"]], insertions: [], deletions: [] });
    await remove();
    expect(written.size).toBe(0);
  });

  it("drops the edits on revert", async () => {
    const { session, context } = await openSession(["a"]);
    session.overlay.setLine(0, "x");
    new KeepDocument(context, portsOf().ports).revert();
    expect(session.overlay.isDirty()).toBe(false);
  });

  it("runs the editor's Save and reports when it fails", async () => {
    const { posted, context } = await openSession(["a"]);
    let runs = 0;
    await new KeepDocument(context, portsOf(async () => void runs++).ports).requestSave();
    const failing = portsOf(async () => {
      throw new Error("no active editor");
    });
    await new KeepDocument(context, failing.ports).requestSave();
    expect(runs).toBe(1);
    expect(posted).toEqual([{ type: "error", message: "Save failed: no active editor" }]);
  });
});

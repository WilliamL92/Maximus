import { describe, expect, it } from "vitest";
import { openSession } from "../../__tests__/fakes";
import { ReplaceResult, ReplaceWriter } from "../../ports/DocumentWriters";
import { IndexBuilder } from "../../ports/IndexBuilder";
import { ReplaceAll } from "../ReplaceAll";

type Progress = (done: number, total: number, replacements: number) => void;

const query = { query: "a", replacement: "b", isRegex: false, caseSensitive: true, wholeWord: false };

const reindexer: IndexBuilder = {
  build: async (_path, index, _workers, onProgress) => {
    onProgress?.({ bytesRead: 0, totalBytes: 10, linesIndexed: 0 });
    onProgress?.({ bytesRead: 10, totalBytes: 10, linesIndexed: 4 });
    index.totalLines = 4;
    index.totalBytes = 10;
  },
};

function writerOf(run: (onProgress: Progress, beforeRename: () => Promise<void>) => Promise<ReplaceResult>): ReplaceWriter {
  return { replaceAll: (_path, _query, onProgress, beforeRename) => run(onProgress, beforeRename) };
}

async function replaceAllWith(writer: ReplaceWriter, accept: boolean) {
  const harness = await openSession(["a", "b"]);
  const asked: string[] = [];
  const confirmation = {
    confirm: async (searched: string, replacement: string) => {
      asked.push(`${searched}>${replacement}`);
      return accept;
    },
  };
  return { ...harness, asked, useCase: new ReplaceAll(harness.context, writer, reindexer, confirmation) };
}

describe("ReplaceAll", () => {
  it("leaves the file alone when the user declines", async () => {
    let ran = false;
    const { posted, asked, useCase } = await replaceAllWith(
      writerOf(async () => {
        ran = true;
        return { replacements: 0 };
      }),
      false,
    );
    await useCase.confirmThenRun(query);
    expect(asked).toEqual(["a>b"]);
    expect(ran).toBe(false);
    expect(posted).toEqual([{ type: "replaceCancelled" }]);
  });

  it("refuses while edits are unsaved", async () => {
    const { session, posted, useCase } = await replaceAllWith(writerOf(async () => ({ replacements: 1 })), true);
    session.overlay.setLine(0, "x");
    await useCase.confirmThenRun(query);
    expect(posted).toEqual([
      { type: "replaceError", message: "Save your pending changes (Ctrl+S) before running Replace All." },
    ]);
  });

  it("rewrites with the file closed for the rename, then indexes it again", async () => {
    let openAtRename = true;
    const { session, posted, useCase } = await replaceAllWith(
      writerOf(async (onProgress, beforeRename) => {
        onProgress(0, 10, 0);
        onProgress(0, 10, 0);
        onProgress(5, 10, 2);
        await beforeRename();
        openAtRename = session.reader !== undefined;
        onProgress(10, 10, 3);
        return { replacements: 3 };
      }),
      true,
    );
    await useCase.confirmThenRun(query);
    expect(openAtRename).toBe(false);
    expect(posted).toEqual([
      { type: "replaceProgress", bytesProcessed: 0, totalBytes: 10, replacements: 0 },
      { type: "replaceProgress", bytesProcessed: 5, totalBytes: 10, replacements: 2 },
      { type: "replaceProgress", bytesProcessed: 10, totalBytes: 10, replacements: 3 },
      { type: "replaceStage", stage: "reindex" },
      { type: "replaceProgress", stage: "reindex", bytesProcessed: 0, totalBytes: 10 },
      { type: "replaceProgress", stage: "reindex", bytesProcessed: 10, totalBytes: 10 },
      { type: "replaceDone", replacements: 3, totalLines: 4, totalBytes: 10 },
    ]);
    expect(session.reader).toBeDefined();
  });

  it("reports a failure and opens the file again", async () => {
    const { session, posted, useCase } = await replaceAllWith(
      writerOf(async (_onProgress, beforeRename) => {
        await beforeRename();
        throw new Error("EPERM: operation not permitted, rename\n    at rename");
      }),
      true,
    );
    await useCase.execute(query);
    expect(posted).toEqual([{ type: "replaceError", message: "EPERM: operation not permitted, rename" }]);
    expect(session.reader).toBeDefined();
  });

  it("still reports when the file cannot be opened again", async () => {
    const { session, readers, posted, useCase } = await replaceAllWith(
      writerOf(async (_onProgress, beforeRename) => {
        await beforeRename();
        readers.failOpen = true;
        throw new Error("disk full");
      }),
      true,
    );
    await useCase.execute(query);
    expect(posted).toEqual([{ type: "replaceError", message: "disk full" }]);
    expect(session.reader).toBeUndefined();
  });
});

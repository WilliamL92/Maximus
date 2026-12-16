import { WebviewRouter } from "../router/WebviewRouter";
import { CopyText } from "../use-cases/CopyText";
import { EditLine } from "../use-cases/EditLine";
import { EditRange } from "../use-cases/EditRange";
import { EditReplies } from "../use-cases/EditReplies";
import { FileAccess } from "../use-cases/FileAccess";
import { FindNext } from "../use-cases/FindNext";
import { KeepDocument } from "../use-cases/KeepDocument";
import { OpenDocument } from "../use-cases/OpenDocument";
import { OriginalLines } from "../use-cases/OriginalLines";
import { QueryHits } from "../use-cases/QueryHits";
import { ReadLines } from "../use-cases/ReadLines";
import { ReplaceAll } from "../use-cases/ReplaceAll";
import { RunSearch } from "../use-cases/RunSearch";
import { SaveDocument } from "../use-cases/SaveDocument";
import { UndoRecorder } from "../use-cases/UndoRecorder";
import { FakeMatchFinder } from "./fake-match-finder";
import { FakeIndexBuilder, FakeProbe, FakeReplaceEngine, FakeWriter } from "./fake-ports";
import { FakeSearchEngine } from "./fake-search-engine";
import { openSession } from "./fakes";

/** A document with every use case wired to fakes, as the composition root
 *  wires them to the real adapters; `fresh` leaves it to be opened. */
export async function wiredSession(lines: string[], fresh = false) {
  const harness = await openSession(lines, fresh);
  const { context, session, file } = harness;
  const fakes = {
    probe: new FakeProbe(file),
    indexBuilder: new FakeIndexBuilder(file),
    writer: new FakeWriter(file),
    replaceEngine: new FakeReplaceEngine(file),
    searchEngine: new FakeSearchEngine(file),
    matchFinder: new FakeMatchFinder(file),
    answers: { confirm: true, sweepAgain: 0, saveFails: false },
    asked: [] as string[],
    stored: new Map<string, string>(),
    saveRuns: [] as number[],
    clipboard: [] as string[],
  };
  const confirmation = {
    confirm: async (query: string) => {
      fakes.asked.push(query);
      return fakes.answers.confirm;
    },
  };
  const sweeper = { sweep: async () => fakes.answers.sweepAgain };
  const backups = {
    write: async (destination: string, content: string) => void fakes.stored.set(destination, content),
    remove: async (destination: string) => void fakes.stored.delete(destination),
    read: async (backupId: string) => fakes.stored.get(backupId),
  };
  const saveCommand = {
    run: async () => {
      fakes.saveRuns.push(fakes.saveRuns.length + 1);
      if (fakes.answers.saveFails) throw new Error("no editor");
    },
  };
  const replies = new EditReplies(context);
  const tools = { replies, undo: new UndoRecorder(context, replies), lines: new OriginalLines(session) };
  const editLine = new EditLine(context, tools);
  const runSearch = new RunSearch(context, fakes.searchEngine, { now: () => 1e6 });
  const files = new FileAccess(context, { indexBuilder: fakes.indexBuilder, probe: fakes.probe }, runSearch);
  const useCases = {
    open: new OpenDocument(context, files, sweeper),
    readLines: new ReadLines(session),
    editLine,
    editRange: new EditRange(context, tools, editLine),
    replies,
    runSearch,
    queryHits: new QueryHits(context, fakes.searchEngine),
    findNext: new FindNext(context, fakes.matchFinder, tools.lines),
    copyText: new CopyText(session, { clipboard: { writeText: async (text) => void fakes.clipboard.push(text) }, mark: "…" }),
    replaceAll: new ReplaceAll(context, { engine: fakes.replaceEngine, confirmation }, files),
    save: new SaveDocument(context, { writer: fakes.writer, probe: fakes.probe, files, replies }),
    keep: new KeepDocument(context, { backups, saveCommand, probe: fakes.probe, files, replies }),
  };
  if (!fresh) await files.refreshIdentity();
  return { ...harness, ...fakes, files, useCases, router: new WebviewRouter(context, useCases) };
}

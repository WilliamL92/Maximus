import { HitStore } from "../../domain/search/HitStore";
import { ReplaceQuery, SearchQuery } from "../../protocol/WebviewRequest";
import { WebviewRouter } from "../router/WebviewRouter";
import { EditLine } from "../use-cases/EditLine";
import { EditRange } from "../use-cases/EditRange";
import { KeepDocument } from "../use-cases/KeepDocument";
import { QueryHits } from "../use-cases/QueryHits";
import { ReadLines } from "../use-cases/ReadLines";
import { ReplaceAll } from "../use-cases/ReplaceAll";
import { RunSearch } from "../use-cases/RunSearch";
import { openSession, RecordedHistory, translator } from "./fakes";

/** Hits on lines 0, 1 and 2, as every search of the routed session finds. */
function threeHits(): HitStore {
  const store = new HitStore();
  const lines = Int32Array.from([0, 1, 2]);
  store.appendBatch(0, { lines, cols: new Int32Array(3), lens: new Int16Array(3).fill(1), count: 3 });
  store.seal();
  return store;
}

/** A session behind a router, its use cases wired to recording fakes. */
export async function routedSession(lines: string[]) {
  const harness = await openSession(lines);
  const { session, context } = harness;
  const searched: SearchQuery[] = [];
  const replaced: ReplaceQuery[] = [];
  const asked: string[] = [];
  const saves: number[] = [];
  const history = new RecordedHistory();
  const engine = {
    search: async (_file: unknown, query: SearchQuery) => {
      searched.push(query);
      return threeHits();
    },
  };
  const writer = {
    replaceAll: async (_path: string, query: ReplaceQuery) => {
      replaced.push(query);
      return { replacements: 0 };
    },
  };
  const confirmation = {
    confirm: async (query: string) => {
      asked.push(query);
      return false;
    },
  };
  const unused = async () => undefined;
  const keepPorts = {
    copier: { copyWithEdits: unused },
    backups: { write: unused, remove: unused },
    saveCommand: { run: async () => void saves.push(1) },
  };
  const router = new WebviewRouter(
    session,
    {
      readLines: new ReadLines(session),
      editLine: new EditLine(context, history),
      editRange: new EditRange(context, history),
      runSearch: new RunSearch(context, engine, { now: () => 1e6 }),
      queryHits: new QueryHits(session),
      replaceAll: new ReplaceAll(context, writer, { build: unused }, confirmation),
      keep: new KeepDocument(context, keepPorts),
    },
    translator,
  );
  return { ...harness, router, searched, replaced, asked, saves };
}

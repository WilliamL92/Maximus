import { anchorsOf, SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { HostEvent } from "../../protocol/HostEvent";
import { EditHistory, Settings, Translator } from "../ports/HostServices";
import { LineReader, LineReaderFactory, ReadLineResult } from "../ports/LineReader";
import { DocumentSession } from "../state/DocumentSession";
import { HistorySync } from "../state/HistorySync";
import { EditorContext } from "../use-cases/EditorContext";

/** A file in memory, read the way the file reader serves it: a line over
 *  `maxLine` characters comes back truncated. */
export class MemoryFile implements LineReaderFactory {
  opened = 0;
  closed = 0;
  failOpen = false;
  failClose = false;
  maxLine = Infinity;
  mtimeMs = 1000;
  /** Runs when an open starts, before it resolves. */
  onOpen?: () => void;

  constructor(public lines: string[]) {}

  get size(): number {
    return this.lines.reduce((sum, line) => sum + line.length + 1, 0);
  }

  /** The index a scan of the file gives. */
  indexInto(index: SparseLineIndex): void {
    index.install({ anchorLines: anchorsOf([0]), anchorOffsets: anchorsOf([0]), newlineCount: this.lines.length, size: this.size, endsWithNewline: true });
  }

  async open(): Promise<LineReader> {
    this.onOpen?.();
    if (this.failOpen) throw new Error("cannot open");
    this.opened++;
    let closed = false;
    const notOpen = (): never => {
      throw new Error("The file is not open.");
    };
    return {
      get closed() {
        return closed;
      },
      readLines: async (start, end) => (closed ? notOpen() : this.lines.slice(start, end).map((line) => this.served(line).text)),
      readLine: async (line) => (closed ? notOpen() : line >= 0 && line < this.lines.length ? this.served(this.lines[line]) : null),
      close: async () => {
        closed = true;
        this.closed++;
        if (this.failClose) throw new Error("cannot close");
      },
    };
  }

  private served(line: string): ReadLineResult {
    return line.length > this.maxLine ? { text: `${line.slice(0, this.maxLine)}…`, truncated: true } : { text: line, truncated: false };
  }
}

/** Fills {0}, {1}… like vscode.l10n.t, so tests read the English text. */
export const translator: Translator = {
  t: (message, ...args) => message.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)])),
};

/** VS Code's side of one document: its undo entries and round trips. */
class FakeEditor implements EditHistory {
  readonly entries: Array<{ undo: () => Promise<void>; redo: () => Promise<void>; label: string }> = [];
  changes = 0;
  roundTrips = 0;

  record(undo: () => Promise<void>, redo: () => Promise<void>, label: string): void {
    this.entries.push({ undo, redo, label });
  }

  changed(): void {
    this.changes++;
  }

  async roundTrip(): Promise<void> {
    this.roundTrips++;
  }
}

export interface OpenSession {
  session: DocumentSession;
  file: MemoryFile;
  posted: HostEvent[];
  context: EditorContext;
  editor: FakeEditor;
  settings: { workers: number; durable: boolean };
}

/** A document over `lines`; already indexed and open unless `fresh`. */
export async function openSession(lines: string[], fresh = false): Promise<OpenSession> {
  const file = new MemoryFile(lines);
  const session = new DocumentSession("/files/sample.log", "sample.log", 1000, file);
  const posted: HostEvent[] = [];
  session.channel = { post: (event) => posted.push(event) };
  if (!fresh) {
    file.indexInto(session.index);
    await session.openReader();
  }
  const editor = new FakeEditor();
  const history = new HistorySync(editor, session.queue, () => session.overlay.isDirty());
  session.onDispose(() => history.dispose());
  const values = { workers: 3, durable: false };
  const settings: Settings = { searchWorkers: () => values.workers, durableSave: () => values.durable };
  return { session, file, posted, editor, settings: values, context: { session, translator, settings, history, windows: false } };
}

export function eventsOf<T extends HostEvent["type"]>(posted: HostEvent[], type: T): Array<Extract<HostEvent, { type: T }>> {
  return posted.filter((event): event is Extract<HostEvent, { type: T }> => event.type === type);
}

export function last<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

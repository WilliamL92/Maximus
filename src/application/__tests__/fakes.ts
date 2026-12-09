import { HostEvent } from "../../protocol/HostEvent";
import { EditHistory, Translator } from "../ports/HostServices";
import { LineReader, LineReaderFactory } from "../ports/LineReader";
import { DocumentSession } from "../state/DocumentSession";
import { EditorContext } from "../use-cases/EditorContext";

/** An in-memory file, read the way the file reader serves it. */
class MemoryReaders implements LineReaderFactory {
  opened = 0;
  closed = 0;
  failOpen = false;
  failClose = false;

  constructor(public lines: string[]) {}

  async open(): Promise<LineReader> {
    if (this.failOpen) throw new Error("cannot open");
    this.opened++;
    return {
      readLines: async (start, end) => this.lines.slice(start, Math.min(end, this.lines.length)),
      close: async () => {
        this.closed++;
        if (this.failClose) throw new Error("cannot close");
      },
    };
  }
}

/** Fills {0}, {1}… like vscode.l10n.t, so tests read the English text. */
export const translator: Translator = {
  t: (message, ...args) => message.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)])),
};

export class RecordedHistory implements EditHistory {
  readonly entries: Array<{ undo: () => void; redo: () => void; label: string }> = [];

  record(undo: () => void, redo: () => void, label: string): void {
    this.entries.push({ undo, redo, label });
  }
}

export interface OpenSession {
  session: DocumentSession;
  readers: MemoryReaders;
  posted: HostEvent[];
  context: EditorContext;
}

export async function openSession(lines: string[]): Promise<OpenSession> {
  const readers = new MemoryReaders(lines);
  const session = new DocumentSession("/files/sample.log", "sample.log", 2, readers);
  session.index.totalLines = lines.length;
  session.index.totalBytes = lines.join("\n").length + 1;
  const posted: HostEvent[] = [];
  session.channel = { post: (event) => posted.push(event) };
  await session.openReader();
  return { session, readers, posted, context: { session, translator, settings: { searchWorkers: () => 3 } } };
}

export function eventsOf<T extends HostEvent["type"]>(posted: HostEvent[], type: T): Array<Extract<HostEvent, { type: T }>> {
  return posted.filter((event): event is Extract<HostEvent, { type: T }> => event.type === type);
}

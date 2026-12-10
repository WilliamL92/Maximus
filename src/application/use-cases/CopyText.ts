import { applyToVirtualRange } from "../../domain/overlay/virtual-lines";
import { CopyOutcome, CopySpan, joinCopied, maxClipboardLength, partOfLine } from "../../protocol/clipboard";
import { Clipboard } from "../ports/HostServices";
import { LineReader } from "../ports/LineReader";
import { DocumentSession } from "../state/DocumentSession";

/** A `copy` as the router checked it: spans in file order. */
export interface CopyRequest {
  spans: CopySpan[];
  wholeLines: boolean;
}

export interface CopyPorts {
  clipboard: Clipboard;
  /** What a line cut at 64 KiB ends with: such a line is not copied whole. */
  mark: string;
}

/** Lines read at a time: a copy of the whole file stops at the limit. */
const chunkLines = 4096;

/** A copy the webview cannot make from the lines it holds: read here,
 *  edits applied, as it would have made it. Queued: the edits sent before
 *  it are applied, and no save closes the file during the read. */
export class CopyText {
  constructor(
    private readonly session: DocumentSession,
    private readonly ports: CopyPorts,
  ) {}

  execute(request: CopyRequest, rev: unknown, requestId: number): Promise<void> {
    const { session } = this;
    return session.queue.run(async () => {
      const reader = session.reader;
      if (!reader || session.disposed) return;
      // A change the webview has not seen yet moved its lines.
      const outcome = rev === session.rev ? await this.copy(request, reader) : "stale";
      session.post({ type: "copied", requestId, outcome });
    });
  }

  private async copy(request: CopyRequest, reader: LineReader): Promise<CopyOutcome> {
    const parts: string[] = [];
    let room = maxClipboardLength;
    for (const span of request.spans) {
      const part = await this.read(span, reader, room);
      if (part.outcome !== "copied") return part.outcome;
      parts.push(part.text);
      room -= part.text.length + 1;
    }
    await this.ports.clipboard.writeText(joinCopied(parts, request.wholeLines));
    return "copied";
  }

  /** The text of `span`, if it fits in `room` characters and its line feed. */
  private async read(span: CopySpan, reader: LineReader, room: number): Promise<{ text: string; outcome: CopyOutcome }> {
    const { session } = this;
    const originalTotal = session.originalTotal();
    const end = Math.min(span.toLine + 1, session.overlay.virtualLineCount(originalTotal));
    const parts: string[] = [];
    let length = -1;
    for (let start = span.fromLine; start < end; start += chunkLines) {
      const range = { start, end: Math.min(start + chunkLines, end), originalTotal };
      const lines = await applyToVirtualRange(session.overlay, range, (from, count) => reader.readLines(from, from + count));
      for (let i = 0; i < lines.length; i++) {
        const part = partOfLine(span, start + i, lines[i], this.ports.mark);
        if (part === null) return { text: "", outcome: "cutLine" };
        length += part.length + 1;
        if (length + 1 > room) return { text: "", outcome: "tooLarge" };
        parts.push(part);
      }
    }
    return { text: parts.join("\n"), outcome: "copied" };
  }
}

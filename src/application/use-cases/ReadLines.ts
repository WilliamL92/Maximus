import { applyToVirtualRange } from "../../domain/overlay/virtual-lines";
import { DocumentSession } from "../state/DocumentSession";

/** Sends virtual lines `start` to `end` excluded, edits applied. */
export class ReadLines {
  constructor(private readonly session: DocumentSession) {}

  async execute(start: number, end: number, requestId: number): Promise<void> {
    const { session } = this;
    const reader = session.reader;
    if (!reader) return;
    const lines = await applyToVirtualRange(
      session.overlay,
      { start, end, originalTotal: session.originalTotal() },
      (origStart, count) => reader.readLines(origStart, origStart + count),
    );
    session.post({ type: "lines", requestId, start, lines });
  }
}

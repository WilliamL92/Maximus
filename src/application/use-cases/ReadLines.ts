import { applyToVirtualRange } from "../../domain/overlay/virtual-lines";
import { DocumentSession } from "../state/DocumentSession";

const attempts = 3;

/** Sends virtual lines `start` to `end` excluded, edits applied. Not
 *  queued behind long operations: only behind the edits sent before. */
export class ReadLines {
  constructor(private readonly session: DocumentSession) {}

  async execute(start: number, end: number, requestId: number): Promise<void> {
    const { session } = this;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await session.queue.editsApplied;
      await session.gate.passed();
      const reader = session.reader;
      if (!reader || session.disposed) return;
      try {
        // Taken before the read, as the lines are: one consistent picture.
        const originalTotal = session.originalTotal();
        const totalLines = session.overlay.virtualLineCount(originalTotal);
        const lines = await applyToVirtualRange(session.overlay, { start, end, originalTotal }, (origStart, count) =>
          reader.readLines(origStart, origStart + count),
        );
        session.post({ type: "lines", requestId, start, lines, totalLines });
        return;
      } catch (error) {
        // The reader was closed under it, a save reaching its rename: it
        // waits for the file to be back and reads again.
        if (!reader.closed) throw error;
      }
    }
  }
}

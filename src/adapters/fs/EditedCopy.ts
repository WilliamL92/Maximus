import { FileHandle } from "node:fs/promises";
import { MaximusError } from "../../domain/errors/MaximusError";
import { PlannedEdit } from "../../domain/save/planned-edit";
import { readFully, writePieces } from "./full-io";

const chunkBytes = 16 * 1024 * 1024;
const progressStepBytes = 1 << 20;

interface Batch {
  read: Promise<number> | null;
  expected: number;
  pieces: () => Uint8Array[];
  endCursor: number;
}

interface Segment {
  from: number;
  to: number;
  data: Uint8Array | null;
}

/** A binary copy of `source` into `target` with the planned edits applied,
 *  from byte `from` of both: what comes before is already in `target`.
 *  Two 16 MB buffers take turns: the next window is read while the current
 *  one is written. Each window goes out in one gathered write of [source
 *  bytes | replacement | source bytes | ...], with no copy into another
 *  buffer. Replaced ranges are never read; nothing is decoded. */
export class EditedCopy {
  private cursor: number;
  private written: number;
  private next = 0;
  private readonly buffers: [Buffer, Buffer];

  constructor(
    private readonly files: { source: FileHandle; target: FileHandle },
    private readonly edits: readonly PlannedEdit[],
    private readonly sourceSize: number,
    from = 0,
  ) {
    this.cursor = from;
    this.written = from;
    const span = sourceSize - from;
    const first = Buffer.allocUnsafe(Math.min(chunkBytes, Math.max(1, span)));
    this.buffers = [first, span > first.length ? Buffer.allocUnsafe(first.length) : first];
  }

  /** Returns the last byte written, -1 when nothing was. */
  async run(onProgress?: (done: number, total: number) => void): Promise<number> {
    let lastByte = -1;
    let lastReport = 0;
    let turn = 0;
    let current = this.planBatch(this.buffers[turn]);
    while (current) {
      if (current.read && (await current.read) !== current.expected) {
        throw new MaximusError("changedWhileSaving", "Unexpected end of file while saving: the file changed on disk. The original file is unchanged.");
      }
      const pieces = current.pieces();
      // The next read starts before this write: the two overlap.
      turn = 1 - turn;
      const following = this.planBatch(this.buffers[turn]);
      this.written += await writePieces(this.files.target, pieces, this.written);
      lastByte = lastByteOf(pieces, lastByte);
      if (onProgress && current.endCursor - lastReport > progressStepBytes) {
        lastReport = current.endCursor;
        onProgress(Math.min(current.endCursor, this.sourceSize), this.sourceSize);
      }
      current = following;
    }
    onProgress?.(this.sourceSize, this.sourceSize);
    return lastByte;
  }

  private planBatch(buffer: Buffer): Batch | null {
    // Edits at the cursor: their data goes out, what they replace is skipped.
    const head: Uint8Array[] = [];
    while (this.next < this.edits.length && this.edits[this.next].start <= this.cursor) {
      const edit = this.edits[this.next++];
      if (edit.data.length > 0) head.push(edit.data);
      if (edit.end > this.cursor) this.cursor = edit.end;
    }
    if (this.cursor >= this.sourceSize) {
      return head.length === 0 ? null : { read: null, expected: 0, pieces: () => head, endCursor: this.cursor };
    }
    const windowStart = this.cursor;
    const { segments, windowEnd } = this.segmentsFrom(windowStart);
    const expected = windowEnd - windowStart;
    const read = readFully(this.files.source, buffer, expected, windowStart);
    // A failed write leaves this read in flight with nobody awaiting it.
    read.catch(() => undefined);
    const pieces = (): Uint8Array[] => {
      for (const segment of segments) {
        if (segment.to > segment.from) head.push(buffer.subarray(segment.from, segment.to));
        if (segment.data) head.push(segment.data);
      }
      return head;
    };
    return { read, expected, pieces, endCursor: this.cursor };
  }

  /** The source bytes of the window from `windowStart`, cut by the edits
   *  inside it. Nothing past an edit that ends beyond the window is read. */
  private segmentsFrom(windowStart: number): { segments: Segment[]; windowEnd: number } {
    let windowEnd = Math.min(this.sourceSize, windowStart + this.buffers[0].length);
    const segments: Segment[] = [];
    let at = windowStart;
    while (this.next < this.edits.length && this.edits[this.next].start < windowEnd) {
      const edit = this.edits[this.next++];
      segments.push({ from: at - windowStart, to: edit.start - windowStart, data: edit.data.length > 0 ? edit.data : null });
      at = edit.end;
      if (at >= windowEnd) {
        windowEnd = edit.start;
        this.cursor = at;
        return { segments, windowEnd };
      }
    }
    segments.push({ from: at - windowStart, to: windowEnd - windowStart, data: null });
    this.cursor = windowEnd;
    return { segments, windowEnd };
  }
}

function lastByteOf(pieces: readonly Uint8Array[], previous: number): number {
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i];
    if (piece.length > 0) return piece[piece.length - 1];
  }
  return previous;
}

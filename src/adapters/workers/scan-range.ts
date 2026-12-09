import { FileHandle } from "node:fs/promises";

export const chunkBytes = 1 << 22;

export interface ScanRange {
  startByte: number;
  endByte: number;
  startLine: number;
}

/** Reads the range chunk by chunk; `visit` gets each chunk and whether it
 *  is the last one, then progress is reported. */
export async function readChunks(
  file: FileHandle,
  range: ScanRange,
  visit: (chunk: Buffer, isLast: boolean) => void,
  onChunk: (bytesDone: number) => void,
): Promise<void> {
  let position = range.startByte;
  while (position < range.endByte) {
    const want = Math.min(chunkBytes, range.endByte - position);
    const buffer = Buffer.allocUnsafe(want);
    const { bytesRead } = await file.read(buffer, 0, want, position);
    if (bytesRead === 0) break;
    position += bytesRead;
    visit(bytesRead === want ? buffer : buffer.subarray(0, bytesRead), position >= range.endByte);
    // Every chunk: the main thread throttles; on a warm cache a chunk can
    // take under a millisecond, and throttling here would drop them all.
    onChunk(position - range.startByte);
  }
}

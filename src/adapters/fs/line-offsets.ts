import { FileHandle } from "node:fs/promises";
import { SparseLineIndex } from "../../domain/index/SparseLineIndex";

const scanBytes = 64 * 1024;

/** Where `line` starts in the file: from the nearest index anchor, a scan
 *  over at most `step` lines. */
export async function offsetOfLine(index: SparseLineIndex, line: number, file: FileHandle): Promise<number> {
  const anchor = index.anchorOf(line);
  let position = anchor.offset;
  let remaining = anchor.skipLines;
  if (remaining === 0) return position;
  const buffer = Buffer.allocUnsafe(scanBytes);
  for (;;) {
    const { bytesRead } = await file.read(buffer, 0, scanBytes, position);
    if (bytesRead === 0) return position;
    const view = buffer.subarray(0, bytesRead);
    for (let feed = view.indexOf(0x0a); feed !== -1; feed = view.indexOf(0x0a, feed + 1)) {
      remaining--;
      if (remaining === 0) return position + feed + 1;
    }
    position += bytesRead;
  }
}

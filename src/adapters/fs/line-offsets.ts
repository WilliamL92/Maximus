import { FileHandle } from "node:fs/promises";
import { LineHint, SparseLineIndex } from "../../domain/index/SparseLineIndex";
import { findNthNewline } from "../bytes/newline-scan";
import { BufferPool } from "./buffer-pool";

const scratch = new BufferPool(64 * 1024, 8);

/** The byte extent of a line. */
export interface LineSpan {
  start: number;
  /** Just past the text: before its "\n" or "\r\n", or the end of the file. */
  contentEnd: number;
  /** Where the next line starts; the end of the file for the last line. */
  next: number;
}

/** Where `line` starts: from the nearest anchor, or from `hint` when it is
 *  closer, a scan over about `step` lines at most. */
export async function offsetOfLine(index: SparseLineIndex, line: number, file: FileHandle, hint?: LineHint): Promise<number> {
  const anchor = index.anchorOf(line, hint);
  let position = anchor.offset;
  let remaining = anchor.skipLines;
  if (remaining === 0) return position;
  const buffer = scratch.acquire();
  try {
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
      if (bytesRead === 0) return position;
      const found = findNthNewline(buffer, 0, bytesRead, remaining);
      if (found >= 0) return position + found + 1;
      remaining += found + 1;
      position += bytesRead;
    }
  } finally {
    scratch.release(buffer);
  }
}

/** Where `line` starts, where its text ends and where the next line starts:
 *  an edited line keeps its own terminator, "\n" or "\r\n", byte for byte. */
export async function lineSpan(index: SparseLineIndex, line: number, file: FileHandle, hint?: LineHint): Promise<LineSpan> {
  const start = await offsetOfLine(index, line, file, hint);
  if (line >= index.totalLines) return { start, contentEnd: start, next: start };
  const buffer = scratch.acquire();
  try {
    let position = start;
    // The last byte of the previous read: a "\r" split from its "\n".
    let previous = -1;
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
      // The end of the file without a terminator: a bare last line.
      if (bytesRead === 0) return { start, contentEnd: position, next: position };
      const feed = buffer.indexOf(0x0a);
      if (feed !== -1 && feed < bytesRead) {
        const at = position + feed;
        const before = feed > 0 ? buffer[feed - 1] : previous;
        return { start, contentEnd: at > start && before === 0x0d ? at - 1 : at, next: at + 1 };
      }
      previous = buffer[bytesRead - 1];
      position += bytesRead;
    }
  } finally {
    scratch.release(buffer);
  }
}

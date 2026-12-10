import { FileHandle } from "node:fs/promises";
import { MaximusError } from "../../domain/errors/MaximusError";

function writeFailed(): MaximusError {
  return new MaximusError("writeFailed", "Write failed (no space left on device?).");
}

/** Writes all of `bytes`: a short write (disk full, quota) is an error,
 *  never a silently truncated file. */
export async function writeFully(file: FileHandle, bytes: Uint8Array, position: number | null = null): Promise<void> {
  let done = 0;
  while (done < bytes.length) {
    const at = position === null ? null : position + done;
    const { bytesWritten } = await file.write(bytes, done, bytes.length - done, at);
    if (!(bytesWritten > 0)) throw writeFailed();
    done += bytesWritten;
  }
}

/** Reads `length` bytes at `position`. A read may return less than asked
 *  (network file systems): it goes on, short only at the real end. */
export async function readFully(file: FileHandle, buffer: Buffer, length: number, position: number): Promise<number> {
  let got = 0;
  while (got < length) {
    const { bytesRead } = await file.read(buffer, got, length - got, position + got);
    if (!(bytesRead > 0)) break;
    got += bytesRead;
  }
  return got;
}

/** One gathered write of the pieces, finished piece by piece if short. */
export async function writePieces(file: FileHandle, pieces: Uint8Array[]): Promise<void> {
  if (pieces.length === 0) return;
  if (pieces.length === 1) return writeFully(file, pieces[0]);
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const { bytesWritten } = await file.writev(pieces);
  if (bytesWritten === total) return;
  if (!(bytesWritten >= 0)) throw writeFailed();
  let skip = bytesWritten;
  for (const piece of pieces) {
    if (skip >= piece.length) {
      skip -= piece.length;
      continue;
    }
    await writeFully(file, skip > 0 ? piece.subarray(skip) : piece);
    skip = 0;
  }
}

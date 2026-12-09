import * as fs from 'fs';
import * as crypto from 'crypto';

/**
 * What a file looked like when it was indexed (or last written by us).
 *
 * Every pending edit is stored by line number and turned into byte offsets
 * through the sparse index. If another program rewrites the file in the
 * meantime, those offsets point into unrelated content and a save would
 * silently corrupt it. `stillDescribes` detects that in O(1) I/O.
 */
export interface FileIdentity {
  size: number;
  mtimeMs: number;
  /** Number of leading bytes covered by the index when the digest was taken. */
  extent: number;
  /** Digest of a few samples of `[0, extent)`. */
  digest: string;
}

const EDGE = 4096;
const INNER = 512;
const INNER_SAMPLES = 14;

async function readFully(
  fh: fs.promises.FileHandle,
  buf: Buffer,
  length: number,
  position: number
): Promise<number> {
  let got = 0;
  while (got < length) {
    const { bytesRead } = await fh.read(buf, got, length - got, position + got);
    if (bytesRead <= 0) break;
    got += bytesRead;
  }
  return got;
}

/**
 * Digest of the first and last 4 KiB of `[0, extent)` plus 14 evenly spaced
 * 512-byte samples: at most 16 small reads whatever the file size. It is
 * not a checksum of the file — it only has to tell "same file, possibly
 * appended to" from "rewritten".
 */
export async function sampleDigest(filePath: string, extent: number): Promise<string> {
  const hash = crypto.createHash('sha256');
  hash.update(String(extent));
  if (extent <= 0) return hash.digest('hex');
  // [position, length] of every sample, in the order they are hashed.
  const plan: Array<[number, number]> = [];
  const head = Math.min(EDGE, extent);
  plan.push([0, head]);
  if (extent > head) {
    const tail = Math.min(EDGE, extent - head);
    if (extent > 16 * EDGE) {
      for (let k = 1; k <= INNER_SAMPLES; k++) {
        plan.push([Math.floor((extent / (INNER_SAMPLES + 1)) * k), INNER]);
      }
    }
    plan.push([extent - tail, tail]);
  }
  let total = 0;
  for (const [, length] of plan) total += length;
  const buf = Buffer.allocUnsafe(total);
  const fh = await fs.promises.open(filePath, 'r');
  let got: number[];
  try {
    // Independent positioned reads: issued together, hashed in order.
    let at = 0;
    got = await Promise.all(plan.map(([position, length]) => {
      const slot = buf.subarray(at, at + length);
      at += length;
      return readFully(fh, slot, length, position);
    }));
  } finally {
    await fh.close();
  }
  let at = 0;
  for (let i = 0; i < plan.length; i++) {
    hash.update(String(got[i]));
    hash.update(buf.subarray(at, at + got[i]));
    at += plan[i][1];
  }
  return hash.digest('hex');
}

/** Identity of the file as it is now. `undefined` if it cannot be read. */
export async function identifyFile(filePath: string, extent: number): Promise<FileIdentity | undefined> {
  try {
    const st = await fs.promises.stat(filePath);
    const covered = Math.min(extent, st.size);
    return { size: st.size, mtimeMs: st.mtimeMs, extent: covered, digest: await sampleDigest(filePath, covered) };
  } catch {
    return undefined;
  }
}

/**
 * true when the first `id.extent` bytes of the file are still the ones
 * that were indexed: the file is untouched, or was only appended to (a log
 * that keeps growing). The digest is only computed when size or
 * modification time moved, so the usual case costs one `stat` (none when
 * the caller already has a fresh one and passes it).
 */
export async function stillDescribes(
  filePath: string,
  id: FileIdentity,
  stat?: { size: number; mtimeMs: number }
): Promise<boolean> {
  const st = stat ?? await fs.promises.stat(filePath);
  if (st.size < id.extent) return false;
  if (st.size === id.size && st.mtimeMs === id.mtimeMs) return true;
  return (await sampleDigest(filePath, id.extent)) === id.digest;
}

import { ScanBuffer } from "../bytes/ScanBuffer";

/** What a job reads into, and what a Replace All writes from. */
type BufferRole = "read" | "write";

/** Past this size a buffer is not kept: a long line grew it. */
const maxKeptBytes = 8 << 20;

const kept = new Map<BufferRole, ScanBuffer>();

/** A buffer of at least `size` bytes for the job this thread runs, kept for
 *  its next job. A pooled thread waiting for work runs no collection: each
 *  job's buffers would pile up as garbage meanwhile (20 jobs left 32 MB a
 *  thread). Jobs run one at a time and use each role once. */
export function threadBuffer(role: BufferRole, size: number): ScanBuffer {
  const buffer = kept.get(role);
  if (buffer && buffer.bytes.length >= size) return buffer;
  const fresh = new ScanBuffer(size);
  if (size <= maxKeptBytes) kept.set(role, fresh);
  return fresh;
}

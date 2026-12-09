import * as os from 'os';

/**
 * Cooperative cancellation shared by the long-running operations (index,
 * search, replace). Unlike a bare `{ aborted: boolean }`, subscribers are
 * told *immediately*, so worker threads get `terminate()`d right away
 * instead of on their next message — a worker stuck in a pathological
 * regex never posts another message.
 */
export class AbortFlag {
  private _aborted = false;
  private listeners: Array<() => void> = [];

  get aborted(): boolean { return this._aborted; }

  abort(): void {
    if (this._aborted) return;
    this._aborted = true;
    const ls = this.listeners;
    this.listeners = [];
    for (const l of ls) {
      try { l(); } catch { /* a listener must never break the abort path */ }
    }
  }

  /** Registers `fn`; returns an unsubscribe function. Fires at once if the
   *  flag is already set. */
  onAbort(fn: () => void): () => void {
    if (this._aborted) {
      try { fn(); } catch { /* */ }
      return () => undefined;
    }
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i !== -1) this.listeners.splice(i, 1);
    };
  }
}

/** Thrown by operations interrupted through an `AbortFlag`. */
export class AbortError extends Error {
  readonly code = 'ABORT_ERR';
  constructor(message = 'Operation aborted') {
    super(message);
    this.name = 'AbortError';
  }
}

export function isAbortError(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: unknown }).code === 'ABORT_ERR';
}

/** Below this size a single worker is used: spawning more costs more than it saves. */
export const MIN_PARALLEL_BYTES = 16 * 1024 * 1024;
/** Each extra worker must have at least this much to chew on to pay for its start-up. */
const MIN_BYTES_PER_WORKER = 8 * 1024 * 1024;

export function availableCores(): number {
  const fn = (os as unknown as { availableParallelism?: () => number }).availableParallelism;
  const n = typeof fn === 'function' ? fn.call(os) : os.cpus().length;
  return Math.max(1, n | 0);
}

/**
 * Number of worker threads for a job over `totalBytes`.
 *   - `requested` <= 0, NaN or missing  -> auto (all available cores)
 *   - `requested` >= 1                  -> that many, capped at the core count
 * The setting comes from user configuration, so it is coerced defensively:
 * a fractional or non-numeric value must never produce a fractional worker
 * count (which used to leave the tail of the file unprocessed).
 */
export function resolveWorkerCount(requested: unknown, totalBytes: number): number {
  const cores = availableCores();
  const req = typeof requested === 'number' && Number.isFinite(requested) ? Math.floor(requested) : 0;
  let n = req >= 1 ? Math.min(req, cores) : cores;
  if (totalBytes < MIN_PARALLEL_BYTES) n = 1;
  n = Math.min(n, Math.floor(totalBytes / MIN_BYTES_PER_WORKER));
  return Math.max(1, n);
}

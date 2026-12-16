/** Cooperative cancellation of indexing, searching and Replace All.
 *  Listeners hear of it at once, so workers are stopped right away: a
 *  worker stuck in a pathological regex never posts another message. */
export class AbortFlag {
  private flagged = false;
  private listeners: Array<() => void> = [];

  get aborted(): boolean {
    return this.flagged;
  }

  abort(): void {
    if (this.flagged) return;
    this.flagged = true;
    const listeners = this.listeners;
    this.listeners = [];
    for (const listener of listeners) notify(listener);
  }

  /** Calls `listener` on abort, at once if it already happened; returns
   *  what unsubscribes it. */
  onAbort(listener: () => void): () => void {
    if (this.flagged) {
      notify(listener);
      return () => undefined;
    }
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((other) => other !== listener);
    };
  }
}

function notify(listener: () => void): void {
  try {
    listener();
  } catch {
    // A listener must never break the abort of the others.
  }
}

/** What an operation stopped through an AbortFlag throws. */
export class AbortError extends Error {
  readonly code = "ABORT_ERR";

  constructor() {
    super("Operation aborted");
    this.name = "AbortError";
  }
}

export function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ABORT_ERR";
}

/** Settles with `promise`, or at once on abort: a save stops a search and
 *  waits for it, so a search must never wait for what the save holds up. */
export function unlessAborted(promise: Promise<unknown>, abort: AbortFlag): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = abort.onAbort(resolve);
    const settle = (): void => {
      unsubscribe();
      resolve();
    };
    promise.then(settle, settle);
  });
}

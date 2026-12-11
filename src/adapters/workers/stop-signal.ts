/** A run's stop request: one cell of shared memory, raised by the host and
 *  read by each of its jobs between two reads of the file. A job runs
 *  synchronously, so no message could reach it before it ends. */
export function newStopCell(): Int32Array {
  return new Int32Array(new SharedArrayBuffer(4));
}

export function raiseStop(cell: Int32Array): void {
  Atomics.store(cell, 0, 1);
}

/** Thrown by a job asked to stop: it unwinds, closing its files on the way. */
export class JobStopped extends Error {}

export class StopSignal {
  constructor(private readonly cell: Int32Array) {}

  check(): void {
    if (Atomics.load(this.cell, 0) !== 0) throw new JobStopped();
  }
}

import { Scheduler } from "../ports/Scheduler";

interface Timer {
  at: number;
  task: () => void;
  every: number;
}

/** A clock and timers moved by hand. */
export class FakeScheduler implements Scheduler {
  time = 1000;
  private nextId = 1;
  private readonly timers = new Map<number, Timer>();
  private readonly frames = new Map<number, () => void>();

  now(): number {
    return this.time;
  }

  after(ms: number, task: () => void): number {
    return this.add({ at: this.time + ms, task, every: 0 });
  }

  cancel(timer: number): void {
    this.timers.delete(timer);
  }

  every(ms: number, task: () => void): number {
    return this.add({ at: this.time + ms, task, every: ms });
  }

  stopEvery(timer: number): void {
    this.timers.delete(timer);
  }

  nextFrame(task: () => void): number {
    const id = this.nextId++;
    this.frames.set(id, task);
    return id;
  }

  get pendingFrames(): number {
    return this.frames.size;
  }

  get pendingTimers(): number {
    return this.timers.size;
  }

  /** Runs the frames asked for so far. */
  flushFrames(): void {
    const tasks = [...this.frames.values()];
    this.frames.clear();
    for (const task of tasks) task();
  }

  /** Moves the clock on by `ms`, running each timer that falls due on the way. */
  advance(ms: number): void {
    const end = this.time + ms;
    for (let next = this.due(end); next; next = this.due(end)) {
      const [id, timer] = next;
      this.time = timer.at;
      if (timer.every) timer.at += timer.every;
      else this.timers.delete(id);
      timer.task();
    }
    this.time = end;
  }

  private due(end: number): [number, Timer] | undefined {
    let first: [number, Timer] | undefined;
    for (const entry of this.timers) {
      if (entry[1].at <= end && (!first || entry[1].at < first[1].at)) first = entry;
    }
    return first;
  }

  private add(timer: Timer): number {
    const id = this.nextId++;
    this.timers.set(id, timer);
    return id;
  }
}

/** Time, timers and frames: a test drives them by hand. */
export interface Scheduler {
  now(): number;
  after(ms: number, task: () => void): number;
  cancel(timer: number): void;
  every(ms: number, task: () => void): number;
  stopEvery(timer: number): void;
  nextFrame(task: () => void): number;
}

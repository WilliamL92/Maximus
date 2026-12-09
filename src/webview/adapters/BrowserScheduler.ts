import { Scheduler } from "../application/ports/Scheduler";

export class BrowserScheduler implements Scheduler {
  now(): number {
    return performance.now();
  }

  after(ms: number, task: () => void): number {
    return window.setTimeout(task, ms);
  }

  cancel(timer: number): void {
    window.clearTimeout(timer);
  }

  every(ms: number, task: () => void): number {
    return window.setInterval(task, ms);
  }

  stopEvery(timer: number): void {
    window.clearInterval(timer);
  }

  nextFrame(task: () => void): number {
    return window.requestAnimationFrame(task);
  }
}

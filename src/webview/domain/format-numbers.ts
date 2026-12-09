/** `done` out of `total` as a percentage; 0 while the total is unknown. */
export function percentOf(done: number, total: number): number {
  return total ? (done / total) * 100 : 0;
}

export function clampPercent(percent: number): number {
  return Math.max(0, Math.min(100, percent));
}

export function megabytes(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1);
}

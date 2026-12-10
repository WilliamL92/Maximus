const defaultStep = 1000;
const minStep = 16;
const maxStep = 1_000_000;

/** The index step from the user's settings: 0, a negative number, a
 *  fraction or a string must never reach the scan loops (a step of 0 once
 *  spun the extension host forever). */
export function sanitizeStep(step: unknown): number {
  const whole = typeof step === "number" && Number.isFinite(step) ? Math.floor(step) : defaultStep;
  return Math.min(maxStep, Math.max(minStep, whole));
}

/** The hit a navigation request lands on, among `count` hits (count > 0).
 *  `current` is the hit on screen, -1 when there is none; next and
 *  previous wrap around the ends. */
export function navigateHits(count: number, direction: unknown, current: number): number {
  switch (direction) {
    case "last":
      return count - 1;
    case "next":
      return current >= 0 ? (current + 1) % count : 0;
    case "prev":
      return current >= 0 ? (current - 1 + count) % count : count - 1;
    case "index":
      return Math.max(0, Math.min(count - 1, current));
    default:
      return 0;
  }
}

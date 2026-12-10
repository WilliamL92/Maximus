/** Hits a search keeps at most: 10 bytes a hit may take about an eighth of
 *  the machine's memory, within 16 M and 268 M hits. Without a limit, `e`
 *  on a 100 GB file would exhaust the extension host. */
export function defaultMaxHits(totalMemory: number): number {
  return Math.max(1 << 24, Math.min(1 << 28, Math.floor(totalMemory / 80)));
}

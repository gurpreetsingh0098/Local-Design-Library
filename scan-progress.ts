export function scanProgressPercent(processed: number, discovered: number, queueBuilt: boolean): number | null {
  if (!queueBuilt || !Number.isFinite(processed) || !Number.isFinite(discovered) || processed < 0 || discovered < 0) {
    return null;
  }
  if (discovered === 0) return 100;
  return Math.min(99, Math.max(0, Math.floor((processed / discovered) * 100)));
}

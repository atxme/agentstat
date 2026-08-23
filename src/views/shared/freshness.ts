/**
 * Freshness policy shared by the dashboard and the Activity Bar view.
 *
 * The threshold is a presentation decision: provider files change while the user
 * works, so data older than this is flagged rather than silently trusted. When
 * the collection layer starts publishing its own staleness signal, only this
 * module needs to change.
 */
export const STALE_AFTER_MS = 15 * 60_000;

export function isStale(collectedAt: string | undefined, now: Date): boolean {
  if (!collectedAt) return false;
  const time = new Date(collectedAt).getTime();
  return Number.isFinite(time) && now.getTime() - time > STALE_AFTER_MS;
}

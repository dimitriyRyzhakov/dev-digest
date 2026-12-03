/* PriorPrs helpers — pure (L1). */

/** `YYYY-MM-DD` of an ISO timestamp (stable on server and client, no locale/timezone drift); raw text when unparsable. */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 10);
}

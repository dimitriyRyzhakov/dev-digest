import { NO_DATA } from "@/lib/format-cost";

/** "42s" · "3m 5s"; an unknown duration is "—". */
export function formatDuration(ms: number | null): string {
  if (ms === null) return NO_DATA;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

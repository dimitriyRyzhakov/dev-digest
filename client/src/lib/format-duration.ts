/** Seconds-formatted duration: 8200 → "8.2s". */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

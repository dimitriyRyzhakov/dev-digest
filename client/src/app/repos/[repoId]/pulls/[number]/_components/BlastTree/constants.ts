/** Chip tones: endpoints blue (globe), crons amber (clock). */
export const ENDPOINT_TONE = { c: "var(--info)", bg: "var(--info-bg)" } as const;
export const CRON_TONE = { c: "var(--warn)", bg: "var(--warn-bg)" } as const;

/** How many leading groups start expanded (server order = rank order). */
export const EXPANDED_BY_DEFAULT = 1;

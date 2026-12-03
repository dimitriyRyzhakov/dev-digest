import type { IconName } from "@devdigest/ui";
import type { BlastStats } from "./helpers";

export const BLAST_VIEWS = ["tree", "graph"] as const;
export type BlastView = (typeof BLAST_VIEWS)[number];

/** Header stats in display order, with their icon (`stat.<key>` labels). */
export const STAT_ITEMS: ReadonlyArray<{ key: keyof BlastStats; icon: IconName }> = [
  { key: "symbols", icon: "Code" },
  { key: "callers", icon: "CornerDownRight" },
  { key: "endpoints", icon: "Globe" },
  { key: "crons", icon: "Clock" },
];

/** Warning tone of the degraded-index badge. */
export const DEGRADED_TONE = { c: "var(--warn)", bg: "var(--warn-bg)" } as const;

/** Skeleton lines shown while the blast radius loads (stable ids for keys). */
export const SKELETON_LINES: ReadonlyArray<{ id: string; width: string }> = [
  { id: "headline", width: "60%" },
  { id: "body-1", width: "100%" },
  { id: "body-2", width: "100%" },
];

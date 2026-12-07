import type { IconName } from "@devdigest/ui";
import { TourSectionId } from "@devdigest/shared/contracts/knowledge";

/** The five sections in page order (TOC, cards, anchors). */
export const SECTION_IDS: readonly TourSectionId[] = TourSectionId.options;

/** Header icon per section card. */
export const SECTION_ICON: Record<TourSectionId, IconName> = {
  architecture: "Boxes",
  critical_paths: "Activity",
  run_locally: "Command",
  reading_path: "ListChecks",
  first_tasks: "Target",
};

/** Copy-state keys (one `useCopy` per page). */
export const COPY_KEY = {
  share: "share",
  link: (id: TourSectionId) => `link:${id}`,
  step: (index: number) => `step:${index}`,
} as const;

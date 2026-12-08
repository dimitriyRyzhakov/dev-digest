import type { OnboardingTour } from "@devdigest/shared";
import { formatUsd } from "@/lib/format-cost";

/** "Generated from index of N files · last refreshed 2h ago · $0.014 · <model>";
    cost and model are omitted when null (AC-31). Labels come in translated. */
export function metaLine(tour: OnboardingTour, labels: { files: string; refreshed: string }): string {
  const parts = [labels.files, labels.refreshed];
  if (tour.cost_usd != null) parts.push(formatUsd(tour.cost_usd));
  if (tour.model) parts.push(tour.model);
  return parts.join(" · ");
}

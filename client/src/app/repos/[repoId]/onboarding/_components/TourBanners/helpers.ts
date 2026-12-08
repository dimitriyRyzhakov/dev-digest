import type { OnboardingTourState } from "@devdigest/shared";

export type TourBanner = "running" | "failed" | "skeleton" | "stale";

/** The index moved to another commit after the tour was generated (AC-53). */
export function isStale(state: OnboardingTourState): boolean {
  const { tour, index } = state;
  return tour != null && index.commit_sha != null && index.commit_sha !== tour.commit_sha;
}

/** Banners above an existing tour, in display order (AC-46, AC-48, AC-49, AC-53).
    While a job runs, the failure and stale banners give way to "Generating…". */
export function bannersFor(state: OnboardingTourState): TourBanner[] {
  if (!state.tour) return [];
  const out: TourBanner[] = [];
  if (state.generation.running) out.push("running");
  else if (state.generation.last_error) out.push("failed");
  if (state.tour.status === "skeleton") out.push("skeleton");
  if (!state.generation.running && isStale(state)) out.push("stale");
  return out;
}

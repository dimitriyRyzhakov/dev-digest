/* hooks/onboarding.ts — React Query hooks for the M5 Onboarding Tour of a repo.
     GET  /repos/:id/onboarding           → OnboardingTourState (DB only, no model call)
     POST /repos/:id/onboarding/generate  → OnboardingGenerateResult (202 accepted / running,
                                            200 not_indexed, 429 over the rate limit)
   The tour text, paths and commands are untrusted repository / model content. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { OnboardingGenerateResult, OnboardingTourState } from "@devdigest/shared";

type Id = string | null | undefined;

/** Poll interval while a generation job runs (AC-46, AC-47). */
export const TOUR_POLL_MS = 2000;

/** Query keys for the onboarding tour — the only place these arrays are spelled. */
export const onboardingKeys = {
  tour: (repoId: Id) => ["onboarding-tour", repoId] as const,
};

const tourPath = (repoId: string) => `/repos/${encodeURIComponent(repoId)}/onboarding`;

/** The stored tour + index + generation state. Refetches every 2 s while a job runs,
    so a reload during generation picks up the result when the job ends. */
export function useOnboardingTour(repoId: Id) {
  return useQuery({
    queryKey: onboardingKeys.tour(repoId),
    queryFn: () => api.get<OnboardingTourState>(tourPath(repoId as string)),
    enabled: !!repoId,
    refetchInterval: (query) => (query.state.data?.generation.running ? TOUR_POLL_MS : false),
  });
}

/** Start a generation job; the tour query is refetched to show the running state. */
export function useGenerateTour(repoId: Id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<OnboardingGenerateResult>(`${tourPath(repoId as string)}/generate`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: onboardingKeys.tour(repoId) });
    },
  });
}

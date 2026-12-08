/* Route: /repos/:repoId/onboarding (M5 Onboarding Tour). Thin route entry — the
   screen lives under _components/OnboardingTourView. `/onboarding` alone is the
   Add repository screen. */
"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { OnboardingTourView } from "./_components/OnboardingTourView";

export default function OnboardingTourPage() {
  const { repoId } = useParams<{ repoId: string }>();
  return (
    <Suspense fallback={null}>
      <OnboardingTourView repoId={repoId} />
    </Suspense>
  );
}

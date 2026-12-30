/* Route: /repos/:repoId/multi-agent/:number?run=<id>&mode=tabs (results). Thin
   route entry — the screen lives under _components/MultiAgentResultsView. */
"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { MultiAgentResultsView } from "../_components/MultiAgentResultsView";

export default function MultiAgentResultsPage() {
  const { repoId, number } = useParams<{ repoId: string; number: string }>();
  // The view reads ?run / ?mode (useSearchParams) → needs its own Suspense.
  return (
    <Suspense fallback={null}>
      <MultiAgentResultsView repoId={repoId} number={Number(number)} />
    </Suspense>
  );
}

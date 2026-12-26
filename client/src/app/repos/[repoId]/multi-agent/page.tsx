/* Route: /repos/:repoId/multi-agent?pr=<number> (Configure run). Thin route
   entry — the screen lives under _components/ConfigureRunView. */
"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { ConfigureRunView } from "./_components/ConfigureRunView";

function ConfigureRunRoute() {
  const { repoId } = useParams<{ repoId: string }>();
  const pr = useSearchParams().get("pr");
  return <ConfigureRunView repoId={repoId} prNumber={pr ? Number(pr) : null} />;
}

export default function ConfigureRunPage() {
  // useSearchParams needs its own Suspense.
  return (
    <Suspense fallback={null}>
      <ConfigureRunRoute />
    </Suspense>
  );
}

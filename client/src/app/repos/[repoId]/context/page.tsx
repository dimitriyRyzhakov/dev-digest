/* Route: /repos/:repoId/context (M5 Project Context). Thin route entry — the
   screen lives under _components/ProjectContextView. */
"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { ProjectContextView } from "./_components/ProjectContextView";

export default function ProjectContextPage() {
  const { repoId } = useParams<{ repoId: string }>();
  return (
    <Suspense fallback={null}>
      <ProjectContextView repoId={repoId} />
    </Suspense>
  );
}

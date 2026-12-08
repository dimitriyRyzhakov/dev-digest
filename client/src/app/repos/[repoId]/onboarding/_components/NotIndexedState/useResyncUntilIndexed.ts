/* useResyncUntilIndexed — start repo-intel indexing and poll the index state
   until the run ends (AC-45). The index state has no "running" flag, so the end
   is detected by `updatedAt` moving past the value seen at the click (same
   signal as the repo-intel badge); then `onIndexed` refreshes the tour state. */
"use client";

import React from "react";
import { useRepoIntelStatus, useResyncRepoIntel } from "@/lib/hooks/repo-intel";

export function useResyncUntilIndexed(repoId: string, onIndexed: () => void) {
  const resync = useResyncRepoIntel(repoId);
  // `updatedAt` at the click; null = not waiting.
  const [since, setSince] = React.useState<string | null>(null);
  const waiting = since !== null;
  const status = useRepoIntelStatus(repoId, waiting);
  const current = status.data?.updatedAt;

  const onIndexedRef = React.useRef(onIndexed);
  React.useEffect(() => {
    onIndexedRef.current = onIndexed;
  });

  React.useEffect(() => {
    if (since === null || current === undefined || current === since) return;
    setSince(null);
    onIndexedRef.current();
  }, [since, current]);

  const start = () => {
    if (!status.data) return;
    setSince(status.data.updatedAt);
    resync.mutate(undefined, { onError: () => setSince(null) });
  };

  return {
    start,
    ready: status.data != null,
    running: waiting || resync.isPending,
    error: resync.error,
  };
}

/* hooks/reviews.ts — React Query + SSE hooks for the A2 reviewer.
   Run a review, stream RunEvents live, act on findings. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient, useIsMutating } from "@tanstack/react-query";
import { api, API_BASE } from "@/lib/api";
import { notify } from "@/lib/toast";
import { SILENT_ERROR_META } from "@/lib/query-meta";
import { coreKeys } from "./core";
import type {
  AgentEstimate,
  BlastRadius,
  FindingActionKind,
  MultiAgentRun,
  MultiAgentRunResponse,
  MultiAgentRunSummary,
  PrBriefResponse,
  PrHistory,
  PrIntentRecalculateResponse,
  PrIntentResponse,
  PrReviewComment,
  ReviewRecord,
  RunEvent,
  RunSummary,
  SmartDiffResponse,
} from "@devdigest/shared";

/** Query keys for reviews / runs / PR comments — the only place these arrays are spelled. */
export const reviewKeys = {
  list: (prId: string | null | undefined) => ["reviews", prId] as const,
  activeRuns: (prId: string | null | undefined) => ["pr-active-runs", prId] as const,
  runs: (prId: string | null | undefined) => ["pr-runs", prId] as const,
  comments: (prId: string | null | undefined) => ["pr-comments", prId] as const,
  intent: (prId: string | null | undefined) => ["pr-intent", prId] as const,
  smartDiff: (prId: string | null | undefined) => ["pr-smart-diff", prId] as const,
  blast: (prId: string | null | undefined) => ["pr-blast", prId] as const,
  history: (prId: string | null | undefined) => ["pr-history", prId] as const,
  brief: (prId: string | null | undefined) => ["pr-brief", prId] as const,
  /** Mutation key of a brief generation — shared so every button of the PR sees it running. */
  briefGenerate: (prId: string | null | undefined) => ["pr-brief-generate", prId] as const,
  /** Prefix: every multi-run read of the PR (named and latest). */
  multiAgentAll: (prId: string | null | undefined) => ["pr-multi-agent", prId] as const,
  multiAgent: (prId: string | null | undefined, runId?: string | null) =>
    ["pr-multi-agent", prId, runId ?? "latest"] as const,
  multiAgentHistory: (repoId: string) => ["multi-agent-history", repoId] as const,
  agentEstimates: () => ["agent-run-estimates"] as const,
};

// ---- PR Brief (M5) — stored, generated on demand (one model call) ----
/** The PR's stored brief; `{ brief: null }` until one is generated. DB only, no model call. */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.brief(prId),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

/**
 * Generate (or refresh) the PR brief. Synchronous on the server: the response
 * holds the new brief, which replaces the cached one (no reload). On failure
 * nothing is replaced, so the previous brief stays on screen.
 */
export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: reviewKeys.briefGenerate(prId),
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    // PrBriefCard shows the failure inline (role=alert): no global toast on top.
    meta: { [SILENT_ERROR_META]: true },
    onSuccess: (data) => {
      qc.setQueryData<PrBriefResponse>(reviewKeys.brief(prId), data);
    },
  });
}

/** True while any brief generation for this PR is in flight (from any component of the page). */
export function useBriefGenerating(prId: string | null | undefined): boolean {
  return useIsMutating({ mutationKey: reviewKeys.briefGenerate(prId) }) > 0;
}

// ---- Blast radius (M4) — read from the repo-intel index, model-free ----
/** Changed symbols → callers → endpoints / crons for the PR (`degraded` + `reason` when the index is not full). */
export function usePrBlast(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.blast(prId),
    queryFn: () => api.get<BlastRadius>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}

/** Prior merged PRs that touched the same files (`{ history: [] }` when none / unavailable). */
export function usePrHistory(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.history(prId),
    queryFn: () => api.get<PrHistory>(`/pulls/${prId}/history`),
    enabled: !!prId,
  });
}

// ---- Smart Diff (M3) — reviewer-ordered file groups, model-free ----
/** The PR's files grouped by role (core → tests → wiring → docs → boilerplate). */
export function usePrSmartDiff(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.smartDiff(prId),
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}

// ---- PR intent (M3) — derived by the review pre-step or on demand ----
/** The PR's cached intent; `{ intent: null }` until a review run derived one. */
export function usePrIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.intent(prId),
    queryFn: () => api.get<PrIntentResponse>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

/**
 * Re-derive the PR intent on demand (no review run): the server re-reads the
 * PR title/body from GitHub and re-runs the classifier. On success the intent
 * cache is replaced with the response and the PR detail (title/description)
 * is refetched. Errors surface through the global mutation toast.
 */
export function useRecalculateIntent(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentRecalculateResponse>(`/pulls/${prId}/intent/recalculate`),
    onSuccess: (data) => {
      qc.setQueryData<PrIntentResponse>(reviewKeys.intent(prId), { intent: data.intent });
      qc.invalidateQueries({ queryKey: reviewKeys.intent(prId) });
      if (data.pr_refreshed) qc.invalidateQueries({ queryKey: coreKeys.pull(prId) });
    },
  });
}

// ---- Active (in-flight) runs — server-side source of truth ----
export interface ActiveRun {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  ran_at: string | null;
}

/** In-flight runs for a PR, from the server (agent_runs where status='running').
   Survives reloads/devices; polls while anything is running so it self-clears. */
export function usePrActiveRuns(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.activeRuns(prId),
    queryFn: () => api.get<ActiveRun[]>(`/pulls/${prId}/runs/active`),
    enabled: !!prId,
    refetchInterval: (query) => ((query.state.data?.length ?? 0) > 0 ? 4000 : false),
  });
}

// ---- Full run history for a PR (every agent_runs row, any status) ----
/** All runs for a PR — done, failed (with error), cancelled, running. Survives
   reload (DB-backed). Polls while anything is running so it self-updates. */
export function usePrRuns(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.runs(prId),
    queryFn: () => api.get<RunSummary[]>(`/pulls/${prId}/runs`),
    enabled: !!prId,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((r) => r.status === "running") ? 4000 : false,
  });
}

// ---- Persisted reviews + findings for a PR ----
export function usePrReviews(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.list(prId),
    queryFn: () => api.get<ReviewRecord[]>(`/pulls/${prId}/reviews`),
    enabled: !!prId,
  });
}

/** Delete one run from the PR's run history (+ its trace). */
export function useDeleteRun(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.del<{ ok: boolean }>(`/runs/${runId}`),
    // Deleting a run also deletes the review it produced (server-side), so drop
    // both the timeline and the Review Runs list from cache.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: reviewKeys.runs(prId) });
      qc.invalidateQueries({ queryKey: reviewKeys.list(prId) });
    },
  });
}

/** Request cancellation of an in-flight run (takes effect at the next step). */
export function useCancelRun() {
  return useMutation({
    mutationFn: (runId: string) => api.post<{ ok: boolean }>(`/runs/${runId}/cancel`),
  });
}

/** Delete a whole review run (one agent's pass) + its findings. */
export function useDeleteReview(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reviewId: string) => api.del<{ ok: boolean }>(`/reviews/${reviewId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: reviewKeys.list(prId) }),
  });
}

// ---- Inline review comments on the "Files changed" tab (proxied to GitHub) --
/** Existing GitHub PR review comments, fetched live. */
export function usePrComments(prId: string | null | undefined) {
  return useQuery({
    queryKey: reviewKeys.comments(prId),
    queryFn: () => api.get<PrReviewComment[]>(`/pulls/${prId}/comments`),
    enabled: !!prId,
  });
}

export interface CreateCommentInput {
  path: string;
  line: number;
  side?: "LEFT" | "RIGHT";
  body: string;
  in_reply_to?: number;
}

/** Post one inline comment (or reply) to GitHub; refreshes the thread list. */
export function useCreatePrComment(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCommentInput) =>
      api.post<PrReviewComment>(`/pulls/${prId}/comments`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: reviewKeys.comments(prId) }),
  });
}

// ---- Multi-Agent Review (M7) ----
/** One multi-run of the PR (`runId`, else the latest; `{ run: null }` when there is none).
   Polls while any of its agents is running. */
export function useMultiAgentRun(prId: string | null | undefined, runId?: string | null) {
  return useQuery({
    queryKey: reviewKeys.multiAgent(prId, runId),
    queryFn: () =>
      api.get<MultiAgentRunResponse>(
        `/pulls/${prId}/multi-agent${runId ? `?run=${encodeURIComponent(runId)}` : ""}`,
      ),
    enabled: !!prId,
    refetchInterval: (query) =>
      query.state.data?.run?.columns.some((c) => c.status === "running") ? 4000 : false,
  });
}

/** The repo's latest multi-runs, newest first. Refreshes every 4 s while one is running. */
export function useMultiAgentHistory(repoId: string) {
  return useQuery({
    queryKey: reviewKeys.multiAgentHistory(repoId),
    queryFn: () => api.get<MultiAgentRunSummary[]>(`/repos/${repoId}/multi-agent-runs`),
    refetchOnMount: "always",
    refetchInterval: (query) => (query.state.data?.some((r) => r.status === "running") ? 4000 : false),
  });
}

/** Average time and cost of every agent, from its latest successful runs. */
export function useAgentEstimates() {
  return useQuery({
    queryKey: reviewKeys.agentEstimates(),
    queryFn: () => api.get<AgentEstimate[]>("/agents/run-estimates"),
  });
}

/** Start the chosen agents on a PR as one multi-run; resolves before they finish. */
export function useStartMultiAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ prId, agentIds }: { prId: string; agentIds: string[] }) =>
      api.post<MultiAgentRun>(`/pulls/${prId}/multi-agent-run`, { agent_ids: agentIds }),
    // Both pickers show the failure inline (role=alert): no global toast on top.
    meta: { [SILENT_ERROR_META]: true },
    onSuccess: (run, { prId }) => {
      qc.setQueryData<MultiAgentRunResponse>(reviewKeys.multiAgent(prId, run.id), { run });
      for (const queryKey of [
        reviewKeys.multiAgentAll(prId),
        reviewKeys.runs(prId),
        reviewKeys.activeRuns(prId),
        reviewKeys.list(prId),
      ]) {
        qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/**
 * Cache refreshers for a PR's runs, for callers that learn about a state
 * change outside React Query (SSE stream settled, run started).
 * Keeps components and pages away from raw query keys.
 */
export function usePrRunsRefresh(prId: string | null | undefined) {
  const qc = useQueryClient();
  return React.useMemo(
    () => ({
      activeRuns: () => {
        if (prId) qc.invalidateQueries({ queryKey: reviewKeys.activeRuns(prId) });
      },
      history: () => {
        if (prId) qc.invalidateQueries({ queryKey: reviewKeys.runs(prId) });
      },
      reviews: () => {
        if (prId) qc.invalidateQueries({ queryKey: reviewKeys.list(prId) });
      },
      intent: () => {
        if (prId) qc.invalidateQueries({ queryKey: reviewKeys.intent(prId) });
      },
      blast: () => {
        if (prId) qc.invalidateQueries({ queryKey: reviewKeys.blast(prId) });
      },
    }),
    [qc, prId],
  );
}

/**
 * Refresh the PR's review data when its in-flight runs settle (active count
 * goes from >0 to 0): reviews, run history, intent, Smart Diff
 * (`finding_lines`), blast radius and prior-PR history, so a tab that isn't streaming the run (Files changed)
 * still updates without a reload. Mount once per screen that shows them.
 */
export function useRefreshOnRunsSettled(prId: string | null | undefined) {
  const qc = useQueryClient();
  const { data: activeRuns } = usePrActiveRuns(prId);
  const active = activeRuns?.length ?? 0;
  const prev = React.useRef(active);

  React.useEffect(() => {
    const was = prev.current;
    prev.current = active;
    if (!prId || was === 0 || active > 0) return;
    for (const queryKey of [
      reviewKeys.list(prId),
      reviewKeys.runs(prId),
      reviewKeys.intent(prId),
      reviewKeys.smartDiff(prId),
      reviewKeys.blast(prId),
      reviewKeys.history(prId),
    ]) {
      qc.invalidateQueries({ queryKey });
    }
  }, [active, prId, qc]);
}

// ---- Finding actions (accept/dismiss) ----
export function useFindingAction() {
  const qc = useQueryClient();
  return useMutation({
    // prId is only read in onSuccess (to refresh that PR's reviews and multi-runs).
    mutationFn: ({ findingId, action, reply }: { findingId: string; action: FindingActionKind; reply?: string; prId?: string }) =>
      api.post<{ finding: ReviewRecord["findings"][number]; memoryId?: string }>(
        `/findings/${findingId}/${action}`,
        reply ? { reply } : undefined,
      ),
    onSuccess: (_d, { prId }) => {
      if (!prId) return;
      qc.invalidateQueries({ queryKey: reviewKeys.list(prId) });
      qc.invalidateQueries({ queryKey: reviewKeys.multiAgentAll(prId) });
    },
  });
}

/**
 * Subscribe to a run's SSE event stream. Returns the accumulated RunEvents and a
 * `running` flag (true from the first render until the stream closes). Used by
 * RunStatus and the trace drawer. Multiple runIds are subscribed in parallel.
 */
export function useRunEvents(runIds: string[]) {
  const [events, setEvents] = React.useState<RunEvent[]>([]);
  const [running, setRunning] = React.useState(runIds.length > 0);
  const key = runIds.join(",");

  React.useEffect(() => {
    if (runIds.length === 0) return;
    setEvents([]);
    setRunning(true);
    const sources: EventSource[] = [];
    let open = runIds.length;

    for (const runId of runIds) {
      const es = new EventSource(`${API_BASE}/runs/${runId}/events`);
      const onMsg = (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(ev.data) as RunEvent;
          setEvents((prev) => [...prev, parsed]);
          // Runtime agent failures arrive as SSE `error` events (not as a
          // mutation/query error), so the global error toast never sees them —
          // surface them here so the user gets a notification without a reload.
          if (parsed.kind === "error" && parsed.msg) notify.error(parsed.msg);
        } catch {
          /* ignore non-JSON keepalive frames (and dataless native error events) */
        }
      };
      // The server tags events with kind as the SSE `event:` name AND emits them
      // as default messages too in some clients — listen broadly.
      es.onmessage = onMsg;
      for (const kind of ["info", "tool", "result", "error"]) {
        es.addEventListener(kind, onMsg as EventListener);
      }
      es.onerror = () => {
        es.close();
        open -= 1;
        if (open <= 0) setRunning(false);
      };
      sources.push(es);
    }

    return () => {
      for (const es of sources) es.close();
      setRunning(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { events, running };
}

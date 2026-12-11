/* hooks/evals.ts — React Query hooks for the agent eval pipeline. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AgentEvalCase,
  AgentEvalCaseDraft,
  AgentEvalCaseInput,
  AgentEvalCaseList,
  AgentEvalComparison,
  AgentEvalDashboard,
  AgentEvalRun,
  AgentEvalRunDetail,
} from "@devdigest/shared";

export const EVAL_POLL_MS = 2000;

/** A run is still in flight while it is queued or running. */
export function isActiveRun(run: Pick<AgentEvalRun, "status">): boolean {
  return run.status === "queued" || run.status === "running";
}

/** refetchInterval value: 2 s while any run is active, otherwise off. */
export function pollInterval(
  runs: ReadonlyArray<Pick<AgentEvalRun, "status">> | undefined | null,
): number | false {
  return runs?.some(isActiveRun) ? EVAL_POLL_MS : false;
}

export const evalKeys = {
  cases: (agentId: string) => ["eval-cases", agentId] as const,
  case: (id: string) => ["eval-case", id] as const,
  draft: (findingId: string, agentId?: string) =>
    ["eval-draft", findingId, agentId ?? null] as const,
  runs: (agentId: string) => ["eval-runs", agentId] as const,
  run: (id: string) => ["eval-run", id] as const,
  compare: (a: string, b: string) => ["eval-compare", a, b] as const,
  dashboard: ["eval-dashboard"] as const,
};

export function useEvalCases(agentId: string | undefined) {
  return useQuery({
    queryKey: evalKeys.cases(agentId ?? ""),
    queryFn: () => api.get<AgentEvalCaseList>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

export function useEvalCase(id: string | undefined, agentId: string | undefined) {
  return useQuery({
    queryKey: evalKeys.case(id ?? ""),
    queryFn: () =>
      api.get<AgentEvalCase>(
        `/eval-cases/${id}?agent_id=${encodeURIComponent(agentId!)}`,
      ),
    enabled: !!id && !!agentId,
  });
}

/** Fetches a prefilled draft; only runs when `enabled` is true. */
export function useEvalDraft(
  findingId: string | undefined,
  agentId?: string,
  enabled = false,
) {
  const qs = agentId ? `?agent_id=${encodeURIComponent(agentId)}` : "";
  return useQuery({
    queryKey: evalKeys.draft(findingId ?? "", agentId),
    queryFn: () =>
      api.get<AgentEvalCaseDraft>(`/findings/${findingId}/eval-draft${qs}`),
    enabled: enabled && !!findingId,
    retry: false,
  });
}

export function useCreateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      agentId,
      input,
    }: {
      agentId: string;
      input: AgentEvalCaseInput;
    }) => api.post<AgentEvalCase>(`/agents/${agentId}/eval-cases`, input),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: evalKeys.cases(v.agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

export function useUpdateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      agentId,
      input,
    }: {
      id: string;
      agentId: string;
      input: AgentEvalCaseInput;
    }) =>
      api.put<AgentEvalCase>(
        `/eval-cases/${id}?agent_id=${encodeURIComponent(agentId)}`,
        input,
      ),
    onSuccess: (data, v) => {
      qc.invalidateQueries({ queryKey: evalKeys.case(v.id) });
      qc.invalidateQueries({ queryKey: evalKeys.cases(data.agent_id) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, agentId }: { id: string; agentId: string }) =>
      api.del<{ dataset_version: number }>(
        `/eval-cases/${id}?agent_id=${encodeURIComponent(agentId)}`,
      ),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: evalKeys.cases(v.agentId) });
      qc.removeQueries({ queryKey: evalKeys.case(v.id) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

export function useStartEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId }: { agentId: string }) =>
      api.post<AgentEvalRun>(`/agents/${agentId}/eval-runs`),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: evalKeys.runs(v.agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.cases(v.agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

export function useEvalRuns(agentId: string | undefined, limit = 50) {
  return useQuery({
    queryKey: evalKeys.runs(agentId ?? ""),
    queryFn: () =>
      api.get<AgentEvalRun[]>(`/agents/${agentId}/eval-runs?limit=${limit}`),
    enabled: !!agentId,
    refetchInterval: (q) => pollInterval(q.state.data),
  });
}

export function useEvalRun(id: string | undefined) {
  return useQuery({
    queryKey: evalKeys.run(id ?? ""),
    queryFn: () => api.get<AgentEvalRunDetail>(`/eval-runs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => {
      const run = q.state.data?.run;
      return run ? pollInterval([run]) : false;
    },
  });
}

export function useEvalComparison(a: string | undefined, b: string | undefined) {
  return useQuery({
    queryKey: evalKeys.compare(a ?? "", b ?? ""),
    queryFn: () =>
      api.get<AgentEvalComparison>(
        `/eval-runs/compare?a=${encodeURIComponent(a!)}&b=${encodeURIComponent(b!)}`,
      ),
    enabled: !!a && !!b,
  });
}

export function useEvalDashboard() {
  return useQuery({
    queryKey: evalKeys.dashboard,
    queryFn: () => api.get<AgentEvalDashboard>("/eval/dashboard"),
    refetchInterval: (q) => pollInterval(q.state.data?.recent_runs),
  });
}

/* hooks/ci.ts — React Query hooks for Export to CI and the CI runs. */
"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SILENT_ERROR_META } from "@/lib/query-meta";
import type {
  CiExport,
  CiExportInputBody,
  CiImportResult,
  CiInstallation,
  CiRun,
  CiTargetCheck,
} from "@devdigest/shared";

export interface CiRunsFilter {
  repo?: string;
  agentId?: string;
}

export type CiPreviewInput = Pick<CiExportInputBody, "repo" | "triggers" | "post_as">;

/** Query keys for the CI domain — the only place these arrays are spelled. */
export const ciKeys = {
  import: () => ["ci-import"] as const,
  /** Prefix: invalidates every filtered run list. */
  runsAll: () => ["ci-runs"] as const,
  runs: (f: CiRunsFilter) => ["ci-runs", f.repo ?? null, f.agentId ?? null] as const,
  /** Prefix: invalidates the installations of every agent. */
  installationsAll: () => ["ci-installations"] as const,
  installations: (agentId: string) => ["ci-installations", agentId] as const,
  target: (agentId: string, repo: string | null) => ["ci-target", agentId, repo] as const,
  preview: (agentId: string, input: CiPreviewInput | null) => ["ci-preview", agentId, input] as const,
};

/**
 * Imports finished runs from GitHub on every mount and on `refetch()`, then
 * refreshes the stored lists. A query, so the lists stay visible meanwhile.
 */
export function useCiImport() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ciKeys.import(),
    queryFn: async () => {
      const result = await api.post<CiImportResult>("/ci/import");
      void qc.invalidateQueries({ queryKey: ciKeys.runsAll() });
      void qc.invalidateQueries({ queryKey: ciKeys.installationsAll() });
      return result;
    },
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
    meta: { [SILENT_ERROR_META]: true },
  });
}

/** The 50 newest imported runs that match the filter. */
export function useCiRuns(filter: CiRunsFilter = {}) {
  const qs = new URLSearchParams();
  if (filter.repo) qs.set("repo", filter.repo);
  if (filter.agentId) qs.set("agent_id", filter.agentId);
  return useQuery({
    queryKey: ciKeys.runs(filter),
    queryFn: () => api.get<CiRun[]>(`/ci/runs?${qs.toString()}`),
  });
}

export function useCiInstallations(agentId: string) {
  return useQuery({
    queryKey: ciKeys.installations(agentId),
    queryFn: () => api.get<CiInstallation[]>(`/agents/${agentId}/ci/installations`),
  });
}

/** Asks GitHub whether another agent already occupies the repository. */
export function useCiTargetCheck(agentId: string, repo: string | null) {
  return useQuery({
    queryKey: ciKeys.target(agentId, repo),
    queryFn: () =>
      api.get<CiTargetCheck>(`/agents/${agentId}/ci/target?repo=${encodeURIComponent(repo!)}`),
    enabled: repo !== null,
    staleTime: 0,
    retry: false,
    meta: { [SILENT_ERROR_META]: true },
  });
}

/** Generated files for the wizard; `null` input pauses it and keeps the last files. */
export function useCiPreview(agentId: string, input: CiPreviewInput | null) {
  return useQuery({
    queryKey: ciKeys.preview(agentId, input),
    queryFn: () => api.post<CiExport>(`/agents/${agentId}/export-ci`, { ...input, action: "files" }),
    enabled: input !== null,
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: false,
    meta: { [SILENT_ERROR_META]: true },
  });
}

/** Opens the export PR or builds the zip; the wizard shows the error inline. */
export function useExportCi(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) =>
      api.post<CiExport>(`/agents/${agentId}/export-ci`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ciKeys.installationsAll() });
      void qc.invalidateQueries({ queryKey: ciKeys.import() });
    },
    meta: { [SILENT_ERROR_META]: true },
  });
}

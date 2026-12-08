/* hooks/project-context.ts — React Query hooks for M5 Project Context: the
   repo's scanned Markdown docs (list, preview, Refresh) and the per-repo doc
   attachments of an agent or a skill (Context tabs). Doc text and paths are
   untrusted repository content. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AgentProjectContext,
  ProjectDocList,
  ProjectDocPreview,
  SkillProjectContext,
} from "@devdigest/shared";

type Id = string | null | undefined;

/** Query keys for project context — the only place these arrays are spelled. */
export const projectContextKeys = {
  docs: (repoId: Id) => ["project-docs", repoId] as const,
  /** Prefix: every preview of one repo. */
  previewAll: (repoId: Id) => ["project-doc-preview", repoId] as const,
  preview: (repoId: Id, path: Id) => ["project-doc-preview", repoId, path] as const,
  /** Prefix: every agent's context (a skill save changes inherited docs). */
  agentAll: () => ["agent-project-context"] as const,
  agent: (agentId: Id, repoId: Id) => ["agent-project-context", agentId, repoId] as const,
  skillAll: () => ["skill-project-context"] as const,
  skill: (skillId: Id, repoId: Id) => ["skill-project-context", skillId, repoId] as const,
};

const docsPath = (repoId: string) => `/repos/${encodeURIComponent(repoId)}/context`;

/** The last doc scan of a repo (`state` tells "not cloned" / "never scanned"). */
export function useProjectDocs(repoId: Id) {
  return useQuery({
    queryKey: projectContextKeys.docs(repoId),
    queryFn: () => api.get<ProjectDocList>(docsPath(repoId as string)),
    enabled: !!repoId,
  });
}

/** Raw doc text at the scanned commit. 404 = not in the scan, 422 = binary / too large. */
export function useProjectDocPreview(repoId: Id, path: Id) {
  return useQuery({
    queryKey: projectContextKeys.preview(repoId, path),
    queryFn: () =>
      api.get<ProjectDocPreview>(`${docsPath(repoId as string)}/doc?path=${encodeURIComponent(path as string)}`),
    enabled: !!repoId && !!path,
    // A 404 / 422 will not change on retry.
    retry: false,
  });
}

/** Sync the clone with the default branch and rescan (synchronous on the server). */
export function useRefreshProjectDocs(repoId: Id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ProjectDocList>(`${docsPath(repoId as string)}/refresh`),
    onSuccess: (data) => {
      qc.setQueryData(projectContextKeys.docs(repoId), data);
      // Token counts, "missing" rows and previews follow the new scan.
      qc.invalidateQueries({ queryKey: projectContextKeys.agentAll() });
      qc.invalidateQueries({ queryKey: projectContextKeys.skillAll() });
      qc.invalidateQueries({ queryKey: projectContextKeys.previewAll(repoId) });
    },
  });
}

export function useAgentContext(agentId: Id, repoId: Id) {
  return useQuery({
    queryKey: projectContextKeys.agent(agentId, repoId),
    queryFn: () =>
      api.get<AgentProjectContext>(
        `/agents/${encodeURIComponent(agentId as string)}/context?repo_id=${encodeURIComponent(repoId as string)}`,
      ),
    enabled: !!agentId && !!repoId,
  });
}

export function useSkillContext(skillId: Id, repoId: Id) {
  return useQuery({
    queryKey: projectContextKeys.skill(skillId, repoId),
    queryFn: () =>
      api.get<SkillProjectContext>(
        `/skills/${encodeURIComponent(skillId as string)}/context?repo_id=${encodeURIComponent(repoId as string)}`,
      ),
    enabled: !!skillId && !!repoId,
  });
}

/** Save the agent's full ordered attachment list for the repo. */
export function useSaveAgentContext(agentId: string, repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paths: string[]) =>
      api.put<AgentProjectContext>(`/agents/${encodeURIComponent(agentId)}/context`, { repo_id: repoId, paths }),
    onSuccess: (data) => {
      qc.setQueryData(projectContextKeys.agent(agentId, repoId), data);
      qc.invalidateQueries({ queryKey: projectContextKeys.docs(repoId) }); // used-by counts
    },
  });
}

/** Save the skill's full ordered attachment list for the repo. */
export function useSaveSkillContext(skillId: string, repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paths: string[]) =>
      api.put<SkillProjectContext>(`/skills/${encodeURIComponent(skillId)}/context`, { repo_id: repoId, paths }),
    onSuccess: (data) => {
      qc.setQueryData(projectContextKeys.skill(skillId, repoId), data);
      qc.invalidateQueries({ queryKey: projectContextKeys.docs(repoId) }); // used-by counts
      qc.invalidateQueries({ queryKey: projectContextKeys.agentAll() }); // inherited rows
    },
  });
}

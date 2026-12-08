/* ContextTab (agent) — repo docs attached to this agent for the ACTIVE repo,
   in send order, plus read-only docs inherited from its sent skills. Every
   tick / reorder saves the full ordered list (shown optimistically while the
   save runs). Map-reduce / auto agents get the "×N in map-reduce" cost note. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent, ProjectDoc } from "@devdigest/shared";
import { ProjectDocsGate, ProjectDocsPicker } from "@/components/project-docs-picker";
import { useAgentContext, useSaveAgentContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "./styles";

const PER_FILE_STRATEGIES: readonly Agent["strategy"][] = ["map-reduce", "auto"];

function AgentContextPicker({ agent, repoId, docs }: { agent: Agent; repoId: string; docs: ProjectDoc[] }) {
  const t = useTranslations("context.tab");
  const ctx = useAgentContext(agent.id, repoId);
  const save = useSaveAgentContext(agent.id, repoId);

  if (ctx.isLoading) return <Skeleton height={160} />;
  if (!ctx.data) return <ErrorState title={t("loadError")} onRetry={() => ctx.refetch()} />;

  const attached = save.isPending && save.variables ? save.variables : ctx.data.attached;
  return (
    <>
      {PER_FILE_STRATEGIES.includes(agent.strategy) && (
        <p style={s.note}>{t("mapReduceNote", { strategy: agent.strategy })}</p>
      )}
      {save.isError && (
        <p role="alert" style={s.error}>
          {t("saveFailed", { message: save.error.message })}
        </p>
      )}
      <ProjectDocsPicker
        repoId={repoId}
        docs={docs}
        context={{ ...ctx.data, attached }}
        saving={save.isPending}
        onChange={(paths) => save.mutate(paths)}
      />
    </>
  );
}

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("context.tab");
  const { repoId } = useActiveRepo();
  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("agentTitle")}</h2>
      <ProjectDocsGate repoId={repoId}>
        {(activeRepoId, docs) => <AgentContextPicker key={activeRepoId} agent={agent} repoId={activeRepoId} docs={docs} />}
      </ProjectDocsGate>
    </div>
  );
}

export default ContextTab;

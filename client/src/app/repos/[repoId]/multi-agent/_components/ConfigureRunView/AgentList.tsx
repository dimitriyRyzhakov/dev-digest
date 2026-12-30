/* AgentList — the selectable agent cards of Configure run, with their loading,
   error and empty states. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { MAX_AGENTS } from "@/lib/agent-selection";
import { useAgents } from "@/lib/hooks";
import { useAgentEstimates } from "@/lib/hooks/reviews";
import { agentColor } from "../../helpers";
import { AgentOptionCard } from "./AgentOptionCard";
import { s } from "./styles";

export function AgentList({ ids, onToggle }: { ids: string[]; onToggle: (agentId: string) => void }) {
  const t = useTranslations("runs.configure");
  const tp = useTranslations("prReview.runReview");
  const { data: agents, isError, refetch } = useAgents();
  const { data: estimates } = useAgentEstimates();

  if (!agents && isError) return <ErrorState title={t("loadErrorTitle")} onRetry={() => refetch()} />;
  if (!agents) return <Skeleton height={180} />;
  if (agents.length === 0) {
    return (
      <Link href="/agents" style={s.link}>
        {tp("noAgents")}
      </Link>
    );
  }
  return (
    <div style={s.cards}>
      {agents.map((agent, i) => (
        <AgentOptionCard
          key={agent.id}
          agent={agent}
          color={agentColor(i)}
          estimate={estimates?.find((e) => e.agent_id === agent.id)}
          checked={ids.includes(agent.id)}
          limitReached={ids.length >= MAX_AGENTS}
          onToggle={() => onToggle(agent.id)}
        />
      ))}
    </div>
  );
}

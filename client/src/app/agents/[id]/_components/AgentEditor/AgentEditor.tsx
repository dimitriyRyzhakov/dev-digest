/* AgentEditor — agent config editor: Config (model + system prompt) and Skills
   (M2: linked skills, order, per-agent switch), Context, Evals (L06)
   and CI (M6). Later milestones add Stats. Tab state lives in ?tab=. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { SkillsTab } from "./_components/SkillsTab";
import { ContextTab } from "./_components/ContextTab";
import { EvalsTab } from "./_components/EvalsTab";
import { CiTab } from "./_components/CiTab";
import { TABS } from "./constants";
import { s } from "./styles";

/** Body of the active tab; unknown keys fall back to Config. */
function EditorTabBody({ agent, tab }: { agent: Agent; tab: string }) {
  switch (tab) {
    case "skills":
      return <SkillsTab agent={agent} />;
    case "context":
      return <ContextTab agent={agent} />;
    case "evals":
      return <EvalsTab agentId={agent.id} agentName={agent.name} />;
    case "ci":
      return <CiTab agent={agent} />;
    default:
      return <ConfigTab agent={agent} />;
  }
}

export function AgentEditor({ agent, tab, onTab }: { agent: Agent; tab: string; onTab: (t: string) => void }) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        {/* key: a different agent remounts the tab with fresh state (no reset effect). */}
        <EditorTabBody key={agent.id} agent={agent} tab={tab} />
      </div>
    </div>
  );
}

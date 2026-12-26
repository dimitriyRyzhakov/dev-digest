/* RunReviewDropdown — "Run Review" trigger on the PR page. Opens the agent
   picker, starts one multi-run with the chosen agents and goes to its results. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useStartMultiAgentRun } from "@/lib/hooks/reviews";
import { AgentPickerPanel } from "./AgentPickerPanel";
import { s } from "./styles";

export function RunReviewDropdown({
  prId,
  repoId,
  prNumber,
  warnMerged = false,
}: {
  prId: string;
  repoId: string;
  prNumber: number;
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
}) {
  const t = useTranslations("prReview.runReview");
  const router = useRouter();
  // Lives here, not in the panel: closing the panel must not lose the request.
  const start = useStartMultiAgentRun();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  // While a start is in flight the panel stays open, so a failure is shown and the selection is kept.
  React.useEffect(() => {
    if (!open || start.isPending) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, start.isPending]);

  const toggle = () => {
    if (start.isPending) return;
    if (!open && start.isError) start.reset();
    setOpen(!open);
  };
  const run = (agentIds: string[]) =>
    start.mutate(
      { prId, agentIds },
      { onSuccess: (res) => router.push(`/repos/${repoId}/multi-agent/${prNumber}?run=${res.id}`) },
    );

  return (
    <div ref={ref} style={s.root}>
      <span title={warnMerged ? t("mergedTooltip") : undefined} style={warnMerged ? s.dimmed : undefined}>
        <Button
          kind="primary"
          size="sm"
          icon="Sparkles"
          iconRight="ChevronDown"
          loading={start.isPending}
          aria-expanded={open}
          onClick={toggle}
        >
          {start.isPending ? t("running") : t("runReview")}
        </Button>
      </span>
      {open && (
        <AgentPickerPanel
          warnMerged={warnMerged}
          pending={start.isPending}
          error={start.error?.message ?? null}
          onRun={run}
        />
      )}
    </div>
  );
}

/* FindingCard — ported from findings.jsx (createElement → TSX).
   Severity icon+label, category, file:line, confidence, markdown rationale +
   suggestion, accept/dismiss actions. Accept/dismiss reflect persisted
   timestamps. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Icon,
  SeverityBadge,
  CategoryTag,
  MonoLink,
  ConfidenceNum,
  Button,
  Markdown,
  type Severity,
  type Category,
} from "@devdigest/ui";
import type { FindingRecord, FindingActionKind, AgentEvalCaseDraft } from "@devdigest/shared";
import { EvalCaseEditor } from "@/components/EvalCaseEditor/EvalCaseEditor";
import { useAgents, useEvalDraft } from "@/lib/hooks";
import { ApiError } from "@/lib/api";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "./constants";
import { lineLabel } from "./helpers";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export interface FindingSource {
  repoFullName?: string | null;
  headSha?: string | null;
}

/** Mounted only after the user clicks "Turn into eval case", so the
    draft/agents queries never run for cards nobody asked about. */
function EvalDraftFlow({ findingId, onClose }: { findingId: string; onClose: () => void }) {
  const te = useTranslations("eval");
  const draft = useEvalDraft(findingId, undefined, true);
  const agents = useAgents();
  const err = draft.error;
  const errText = !err
    ? null
    : err instanceof ApiError && err.status === 422
      ? err.message || te("finding.noDiffToReplay")
      : te("finding.draftError");
  const data: AgentEvalCaseDraft | undefined = draft.data;
  const agentId = data?.agent_id ?? undefined;
  const existingId = data?.existing_case_id ?? undefined;
  const href = () => (agentId ? `/agents/${agentId}?tab=evals` : "/agents");

  return (
    <>
      {draft.isLoading && <div style={s.evalHint}>{te("finding.loadingDraft")}</div>}
      {errText && (
        <div role="alert" style={s.evalHint}>
          {errText}
        </div>
      )}
      {existingId && (
        <div style={s.evalHint}>
          <a href={href()}>{te("caseEditor.openExisting")}</a>
        </div>
      )}
      {data && (
        <EvalCaseEditor
          mode="draft"
          initial={{ ...data, agent_id: agentId }}
          agents={agents.data ?? []}
          existingCaseHref={href}
          onClose={onClose}
        />
      )}
    </>
  );
}

export function FindingCard({
  f,
  focused,
  defaultExpanded,
  onAction,
  pending,
  source,
  variant = "card",
}: {
  f: FindingRecord;
  focused?: boolean;
  defaultExpanded?: boolean;
  /**
   * `inline` — under its own diff line: no file:line meta row (one-line header).
   * `multi-agent` — adds the Learn button, always disabled: it needs the Memory feature.
   */
  variant?: "card" | "inline" | "multi-agent";
  onAction?: (action: FindingActionKind, reply?: string) => void;
  pending?: boolean;
  /** Where the finding's file lives on GitHub; both parts set → file:line links there. */
  source?: FindingSource;
}) {
  const t = useTranslations("prReview");
  const te = useTranslations("eval");
  const [expanded, setExpanded] = React.useState(defaultExpanded ?? false);
  const sevColor = SEV_COLOR[f.severity] ?? SEV_COLOR_FALLBACK;
  const fileHref =
    source?.repoFullName && source.headSha
      ? githubBlobUrl(source.repoFullName, source.headSha, f.file, f.start_line, f.end_line)
      : undefined;
  const accepted = !!f.accepted_at;
  const dismissed = !!f.dismissed_at;
  const muted = accepted || dismissed;
  const triaged = accepted || dismissed;
  const [evalOpen, setEvalOpen] = React.useState(false);

  return (
    <div data-finding-id={f.id} style={s.card(!!focused, sevColor, muted)}>
      <div onClick={() => setExpanded((e) => !e)} style={s.header}>
        <div style={s.badgeWrap} role="img" aria-label={f.severity} title={f.severity}>
          <SeverityBadge severity={f.severity as Severity} compact />
        </div>
        <div style={s.headerMain}>
          <div style={s.titleRow}>
            <span style={s.title(muted, dismissed)}>{f.title}</span>
            <CategoryTag category={f.category as Category} />
            {accepted && <span style={s.acceptedTag}>{t("finding.accepted")}</span>}
            {dismissed && <span style={s.dismissedTag}>{t("finding.dismissed")}</span>}
          </div>
          {variant !== "inline" && (
            <div style={s.metaRow}>
              <MonoLink href={fileHref}>
                {f.file}:{lineLabel(f)}
              </MonoLink>
              <ConfidenceNum value={f.confidence} />
            </div>
          )}
        </div>
        <Icon.ChevronDown size={16} style={s.chevron(expanded)} />
      </div>

      {expanded && (
        <div style={s.body}>
          <div style={s.prose}>
            <Markdown>{f.rationale}</Markdown>
          </div>
          {f.suggestion && (
            <div style={s.suggestionWrap}>
              <div style={s.suggestionLabel}>{t("finding.suggestedFix")}</div>
              <div style={s.prose}>
                <Markdown>{f.suggestion}</Markdown>
              </div>
            </div>
          )}

          <div style={s.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => onAction?.("accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => onAction?.("dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
            {variant === "multi-agent" && (
              <Button kind="ghost" size="sm" icon="Brain" disabled title={t("finding.learnNeedsMemory")}>
                {t("finding.learn")}
              </Button>
            )}
            <Button
              kind="ghost"
              size="sm"
              disabled={!triaged || pending}
              title={triaged ? undefined : te("finding.mustTriageFirst")}
              onClick={() => setEvalOpen((o) => !o)}
            >
              {te("finding.turnIntoCase")}
            </Button>
          </div>
          {!triaged && <div style={s.evalHint}>{te("finding.mustTriageFirst")}</div>}
          {evalOpen && <EvalDraftFlow findingId={f.id} onClose={() => setEvalOpen(false)} />}
        </div>
      )}
    </div>
  );
}

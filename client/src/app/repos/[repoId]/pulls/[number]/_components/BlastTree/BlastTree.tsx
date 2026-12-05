/* BlastTree — one collapsible row per downstream group (server order = rank
   order): callers as `file:line` links to GitHub at the PR head, then endpoint
   and cron chips as separate groups, then one muted line of changed symbols
   without callers. Symbol / file / route names are repo content: plain text only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import { githubBlobUrl } from "@/lib/github-urls";
import type { DownstreamImpact } from "@/lib/types";
import { CRON_TONE, ENDPOINT_TONE, EXPANDED_BY_DEFAULT } from "./constants";
import { s } from "./styles";

interface BlastTreeProps {
  downstream: DownstreamImpact[];
  /** Changed symbols that have no callers (pure helper in BlastCard). */
  uncalled: string[];
  repoFullName: string | null;
  headSha: string | null | undefined;
}

export function BlastTree({ downstream, uncalled, repoFullName, headSha }: BlastTreeProps) {
  const t = useTranslations("blast");
  return (
    <div>
      <ul style={s.list}>
        {downstream.map((d, i) => (
          <ImpactRow
            key={`${d.symbol}:${d.callers[0]?.file ?? ""}:${d.callers[0]?.line ?? ""}`}
            impact={d}
            defaultOpen={i < EXPANDED_BY_DEFAULT}
            repoFullName={repoFullName}
            headSha={headSha}
          />
        ))}
      </ul>
      {uncalled.length > 0 && (
        <p style={s.uncalled}>
          {t("noCallers", { symbols: uncalled.join(", ") })}
        </p>
      )}
    </div>
  );
}

function ImpactRow({
  impact,
  defaultOpen,
  repoFullName,
  headSha,
}: {
  impact: DownstreamImpact;
  defaultOpen: boolean;
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState(defaultOpen);
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <li style={s.row}>
      <button
        type="button"
        style={s.rowHeader}
        aria-expanded={open}
        aria-label={t("toggleSymbol", { symbol: impact.symbol })}
        onClick={() => setOpen((v) => !v)}
      >
        <Chevron size={14} />
        <Icon.Code size={13} />
        <span className="mono" style={s.symbolName}>
          {impact.symbol}()
        </span>
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </button>
      {open && (
        <div style={s.body}>
          <ul style={s.callers}>
            {impact.callers.map((c) => (
              <li key={`${c.file}:${c.line}:${c.name}`} style={s.caller}>
                <Icon.CornerDownRight size={12} style={s.callerIcon} />
                <CallerLocation file={c.file} line={c.line} repoFullName={repoFullName} headSha={headSha} />
                <span className="mono" style={s.callerName}>
                  {c.name}
                </span>
              </li>
            ))}
          </ul>
          <ChipGroup label={t("groups.endpoints")} items={impact.endpoints_affected} kind="endpoint" />
          <ChipGroup label={t("groups.crons")} items={impact.crons_affected} kind="cron" />
        </div>
      )}
    </li>
  );
}

function CallerLocation({
  file,
  line,
  repoFullName,
  headSha,
}: {
  file: string;
  line: number;
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  const text = `${file}:${line}`;
  if (!repoFullName || !headSha) {
    return (
      <span className="mono" style={s.callerLoc} title={text}>
        <bdi dir="ltr">{text}</bdi>
      </span>
    );
  }
  return (
    <a
      className="mono"
      style={s.callerLoc}
      href={githubBlobUrl(repoFullName, headSha, file, line)}
      target="_blank"
      rel="noopener noreferrer"
      title={text}
    >
      <bdi dir="ltr">{text}</bdi>
    </a>
  );
}

function ChipGroup({ label, items, kind }: { label: string; items: string[]; kind: "endpoint" | "cron" }) {
  if (items.length === 0) return null;
  const tone = kind === "endpoint" ? ENDPOINT_TONE : CRON_TONE;
  return (
    <div style={s.chipGroup} role="group" aria-label={label}>
      <span style={s.groupLabel}>{label}</span>
      {items.map((item) => (
        <Badge key={item} color={tone.c} bg={tone.bg} icon={kind === "endpoint" ? "Globe" : "Clock"} mono>
          {item}
        </Badge>
      ))}
    </div>
  );
}

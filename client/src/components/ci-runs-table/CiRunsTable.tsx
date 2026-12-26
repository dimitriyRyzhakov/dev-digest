"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import { formatUsd, NO_DATA } from "@/lib/format-cost";
import { CiStatusBadge } from "./CiStatusBadge";
import { formatDuration } from "./helpers";
import { s } from "./styles";

/** Imported CI runs, newest first; a missing value shows "—", never zero. */
export function CiRunsTable({ runs, hideAgent = false }: { runs: CiRun[]; hideAgent?: boolean }) {
  const t = useTranslations("ci.runs");
  const format = useFormatter();
  return (
    <div style={s.scroll}>
      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.head}>{t("table.pullRequest")}</th>
            <th style={s.head}>{t("table.repo")}</th>
            {!hideAgent && <th style={s.head}>{t("table.agent")}</th>}
            <th style={s.head}>{t("table.status")}</th>
            <th style={s.head}>{t("table.verdict")}</th>
            <th style={s.head}>{t("table.findings")}</th>
            <th style={s.head}>{t("table.cost")}</th>
            <th style={s.head}>{t("table.duration")}</th>
            <th style={s.head}>{t("table.time")}</th>
            <th style={s.head}>{t("table.job")}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} style={s.row}>
              <td style={s.cell} className="mono">{r.pr_number === null ? NO_DATA : `#${r.pr_number}`}</td>
              <td style={s.cell} className="mono">{r.repo ?? NO_DATA}</td>
              {!hideAgent && <td style={s.cell}>{r.agent_name ?? NO_DATA}</td>}
              <td style={s.cell}>
                <CiStatusBadge status={r.status} />
              </td>
              <td style={s.cell}>{r.verdict ? t(`verdict.${r.verdict}`) : NO_DATA}</td>
              <td style={s.cell} className="tnum">{r.findings_count ?? NO_DATA}</td>
              <td style={s.cell} className="tnum">{formatUsd(r.cost_usd)}</td>
              <td style={s.cell} className="tnum">{formatDuration(r.duration_ms)}</td>
              <td style={s.cell} title={new Date(r.ran_at).toLocaleString()}>
                {format.relativeTime(new Date(r.ran_at))}
              </td>
              <td style={s.cell}>
                {r.github_url ? (
                  <a href={r.github_url} target="_blank" rel="noopener noreferrer" style={s.link}>
                    {t("view")}
                  </a>
                ) : (
                  NO_DATA
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

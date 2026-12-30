/* ProjectContextRow — Configuration value for "Project context": one line per
   attached doc (path · source · tokens · truncated · skip reason), the
   unavailable reason, or "none" for runs without docs and pre-M5 traces. */
"use client";

import { useTranslations } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import { s } from "./styles";

export function ProjectContextRow({ trace }: { trace: RunTrace }) {
  const t = useTranslations("runs.trace.config");
  const entries = trace.project_context ?? [];

  if (entries.length === 0) {
    return (
      <span style={s.none}>
        {trace.project_context_unavailable ? t(`pcUnavailable.${trace.project_context_unavailable}`) : t("none")}
      </span>
    );
  }
  return (
    <ul style={s.list} data-testid="project-context-entries">
      {entries.map((e) => (
        <li key={e.path} style={s.item(e.status === "skipped")}>
          <span className="mono" style={s.path}>
            {e.path}
          </span>
          <span style={s.meta}>{t("pcSource", { kind: e.source_kind, name: e.source_name })}</span>
          {e.tokens != null && <span style={s.meta}>{t("pcTokens", { count: e.tokens })}</span>}
          {e.truncated && <span style={s.warn}>{t("pcTruncated")}</span>}
          {e.status === "skipped" && (
            <span style={s.warn}>{t("pcSkipped", { reason: t(`pcReason.${e.skip_reason ?? "not_found"}`) })}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export default ProjectContextRow;

/* DocPreviewPane — right column: the selected doc's path, "Used by N agents ·
   M skills", and its rendered preview at the scanned commit. */
"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ProjectDocUsedBy } from "@devdigest/shared";
import { DocPreviewBody } from "@/components/project-docs-picker";
import { s } from "./styles";

const NONE: ProjectDocUsedBy = { agents: 0, skills: 0 };

export function DocPreviewPane({
  repoId,
  path,
  usedBy,
}: {
  repoId: string;
  path: string | null;
  usedBy: ProjectDocUsedBy | undefined;
}) {
  const t = useTranslations("context");
  if (!path) return <p style={s.placeholder}>{t("selectDoc")}</p>;
  const counts = usedBy ?? NONE;
  return (
    <>
      <header style={s.header}>
        <span className="mono" style={s.path}>
          {path}
        </span>
        <span style={s.usedBy}>
          <Icon.Cpu size={13} />
          {t("usedBy", { agents: counts.agents, skills: counts.skills })}
        </span>
      </header>
      <div style={s.body}>
        <DocPreviewBody key={path} repoId={repoId} path={path} />
      </div>
    </>
  );
}

export default DocPreviewPane;

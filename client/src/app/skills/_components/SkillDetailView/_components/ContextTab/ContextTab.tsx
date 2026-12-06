/* ContextTab (skill) — repo docs attached to this skill for the ACTIVE repo,
   in send order. Every agent that sends the skill inherits them. Shows the
   picker and a "Serializes as" box: the `## Project context` heading and the
   attached paths in send order. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { ProjectDoc, Skill } from "@devdigest/shared";
import { ProjectDocsGate, ProjectDocsPicker } from "@/components/project-docs-picker";
import { useSaveSkillContext, useSkillContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "./styles";

function SkillContextPicker({ skill, repoId, docs }: { skill: Skill; repoId: string; docs: ProjectDoc[] }) {
  const t = useTranslations("context.tab");
  const ctx = useSkillContext(skill.id, repoId);
  const save = useSaveSkillContext(skill.id, repoId);

  if (ctx.isLoading) return <Skeleton height={160} />;
  if (!ctx.data) return <ErrorState title={t("loadError")} onRetry={() => ctx.refetch()} />;

  const attached = save.isPending && save.variables ? save.variables : ctx.data.attached;
  return (
    <>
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
      <div style={s.serialize}>
        <SectionLabel>{t("serializesAs")}</SectionLabel>
        <pre className="mono" data-testid="serializes-as" style={s.serializeBox}>
          {[t("serializesHeading"), ...attached.map((path) => `- ${path}`)].join("\n")}
        </pre>
      </div>
    </>
  );
}

export function ContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("context.tab");
  const { repoId } = useActiveRepo();
  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("skillTitle")}</h2>
      <p style={s.note}>{t("skillInheritNote")}</p>
      <ProjectDocsGate repoId={repoId}>
        {(activeRepoId, docs) => <SkillContextPicker key={activeRepoId} skill={skill} repoId={activeRepoId} docs={docs} />}
      </ProjectDocsGate>
    </div>
  );
}

export default ContextTab;

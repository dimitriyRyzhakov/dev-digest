/* PrSelect — the pull request selector of Configure run, with its error and
   empty states. */
"use client";

import { useTranslations } from "next-intl";
import { Button, Dropdown, ErrorState } from "@devdigest/ui";
import type { PrMeta } from "@devdigest/shared";
import { usePulls } from "@/lib/hooks";
import { s } from "./styles";

export function PrSelect({
  repoId,
  selected,
  onSelect,
}: {
  repoId: string;
  selected: PrMeta | null;
  onSelect: (number: number) => void;
}) {
  const t = useTranslations("runs");
  const { data: pulls, isLoading, isError, refetch } = usePulls(repoId);

  if (!pulls && isError) return <ErrorState title={t("configure.pullsErrorTitle")} onRetry={() => refetch()} />;
  if (pulls?.length === 0) return <p style={s.muted}>{t("configure.noPulls")}</p>;
  return (
    <Dropdown
      width={420}
      items={(pulls ?? []).map((p) => ({
        label: t("page.prItem", { number: p.number, title: p.title }),
        onClick: () => onSelect(p.number),
      }))}
      trigger={
        <Button icon="GitPullRequest" iconRight="ChevronDown" loading={isLoading} style={s.prButton}>
          <span style={s.prLabel}>
            {selected ? t("page.prItem", { number: selected.number, title: selected.title }) : t("page.selectPr")}
          </span>
        </Button>
      }
    />
  );
}

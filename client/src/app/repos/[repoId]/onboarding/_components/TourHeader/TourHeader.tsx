/* TourHeader — "Onboarding for <repo>", the meta line (files · relative time ·
   cost · model, AC-31), the dropped-items note (AC-51), Regenerate (disabled
   while a job runs, AC-46) and Share link with a "Copied" state (AC-55). */
"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { OnboardingTour } from "@devdigest/shared";
import { metaLine } from "./helpers";
import { s } from "./styles";

interface TourHeaderProps {
  name: string;
  tour: OnboardingTour;
  running: boolean;
  onRegenerate: () => void;
  share: { copied: boolean; onCopy: () => void };
}

export function TourHeader({ name, tour, running, onRegenerate, share }: TourHeaderProps) {
  const t = useTranslations("onboarding");
  const format = useFormatter();
  const meta = metaLine(tour, {
    files: t("meta.files", { count: tour.files_indexed }),
    refreshed: t("meta.refreshed", { when: format.relativeTime(new Date(tour.generated_at)) }),
  });

  return (
    <header style={s.root}>
      <div style={s.titleCol}>
        <h1 style={s.title}>
          {t.rich("heading", {
            name,
            accent: (chunks) => (
              <span className="mono" style={s.accent}>
                {chunks}
              </span>
            ),
          })}
        </h1>
        <p style={s.meta}>{meta}</p>
        {tour.dropped_count > 0 && (
          <p role="note" style={s.dropped}>
            {t("dropped", { count: tour.dropped_count })}
          </p>
        )}
      </div>
      <div style={s.actions}>
        <Button kind="secondary" icon="RefreshCw" loading={running} disabled={running} onClick={onRegenerate}>
          {running ? t("actions.generating") : t("actions.regenerate")}
        </Button>
        <Button kind="secondary" icon={share.copied ? "Check" : "Link"} onClick={share.onCopy}>
          {share.copied ? t("actions.copied") : t("actions.share")}
        </Button>
      </div>
    </header>
  );
}

export default TourHeader;

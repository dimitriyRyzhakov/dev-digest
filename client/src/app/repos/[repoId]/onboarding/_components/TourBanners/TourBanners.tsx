/* TourBanners — status banners above an existing tour: generating (AC-46),
   last generation failed + Retry (AC-48), skeleton with its reason (AC-49),
   stale index + Regenerate (AC-53). Reasons are server text: plain text. */
"use client";

import { useTranslations } from "next-intl";
import { Button, Icon, type IconName } from "@devdigest/ui";
import type { OnboardingTourState } from "@devdigest/shared";
import { bannersFor, type TourBanner } from "./helpers";
import { s, type Tone } from "./styles";

const LOOK: Record<TourBanner, { icon: IconName; tone: Tone; role: "status" | "alert" | "note" }> = {
  running: { icon: "RefreshCw", tone: "info", role: "status" },
  failed: { icon: "AlertOctagon", tone: "crit", role: "alert" },
  skeleton: { icon: "AlertTriangle", tone: "warn", role: "note" },
  stale: { icon: "Clock", tone: "warn", role: "note" },
};

interface TourBannersProps {
  state: OnboardingTourState;
  /** Retry / Regenerate; disabled while a request is pending. */
  onRegenerate: () => void;
  busy: boolean;
}

export function TourBanners({ state, onRegenerate, busy }: TourBannersProps) {
  const t = useTranslations("onboarding");
  const banners = bannersFor(state);
  if (banners.length === 0) return null;
  const unknown = t("unknownReason");
  const text: Record<TourBanner, string> = {
    running: t("banner.running"),
    failed: t("banner.failed", { reason: state.generation.last_error ?? unknown }),
    skeleton: t("banner.skeleton", { reason: state.tour?.reason ?? unknown }),
    stale: t("banner.stale"),
  };
  const action: Partial<Record<TourBanner, string>> = {
    failed: t("actions.retry"),
    stale: t("actions.regenerate"),
  };

  return (
    <div style={s.stack}>
      {banners.map((b) => {
        const look = LOOK[b];
        const BIcon = Icon[look.icon];
        const label = action[b];
        return (
          <div key={b} role={look.role} style={s.banner(look.tone)}>
            <BIcon size={15} style={s.icon} aria-hidden />
            <span style={s.text}>{text[b]}</span>
            {label && (
              <Button kind="secondary" size="sm" icon="RefreshCw" disabled={busy} onClick={onRegenerate}>
                {label}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default TourBanners;

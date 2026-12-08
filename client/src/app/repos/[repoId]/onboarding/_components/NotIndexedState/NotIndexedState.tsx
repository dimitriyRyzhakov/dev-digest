/* NotIndexedState — the repository has no index yet (AC-45): Generate is shown
   disabled, Resync starts indexing and polls until it ends, then the tour
   state is refreshed. */
"use client";

import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { useResyncUntilIndexed } from "./useResyncUntilIndexed";
import { s } from "./styles";

export function NotIndexedState({ repoId, onIndexed }: { repoId: string; onIndexed: () => void }) {
  const t = useTranslations("onboarding");
  const resync = useResyncUntilIndexed(repoId, onIndexed);
  return (
    <div style={s.root}>
      <span style={s.icon} aria-hidden>
        <Icon.Database size={22} />
      </span>
      <h2 style={s.title}>{t("states.notIndexed.title")}</h2>
      <p style={s.body}>{t("states.notIndexed.body")}</p>
      <div style={s.actions}>
        <Button kind="secondary" icon="Sparkles" disabled>
          {t("actions.generate")}
        </Button>
        <Button
          kind="primary"
          icon="RefreshCw"
          loading={resync.running}
          disabled={!resync.ready || resync.running}
          onClick={resync.start}
        >
          {resync.running ? t("states.notIndexed.resyncing") : t("states.notIndexed.resync")}
        </Button>
      </div>
      {resync.error && (
        <p role="alert" style={s.error}>
          {t("states.notIndexed.resyncFailed", { message: resync.error.message })}
        </p>
      )}
    </div>
  );
}

export default NotIndexedState;

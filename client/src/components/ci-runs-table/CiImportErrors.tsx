"use client";

import { useTranslations } from "next-intl";
import type { CiImportResult } from "@devdigest/shared";
import { s } from "./styles";

/** Why the last import failed, in whole or for single repositories. */
export function CiImportErrors({
  error,
  failures = [],
}: {
  error: Error | null;
  failures?: CiImportResult["failures"];
}) {
  const t = useTranslations("ci.runs");
  if (!error && failures.length === 0) return null;
  return (
    <div role="alert" style={s.errors}>
      {error ? (
        <div>{t("importFailed", { message: error.message })}</div>
      ) : (
        failures.map((f) => <div key={f.repo}>{t("repoImportFailed", f)}</div>)
      )}
    </div>
  );
}

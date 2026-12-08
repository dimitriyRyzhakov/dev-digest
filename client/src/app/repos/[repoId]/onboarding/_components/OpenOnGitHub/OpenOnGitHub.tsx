/* OpenOnGitHub — "Open" link to a file's GitHub blob at the tour's commit, in a
   new tab (AC-37, AC-38). The accessible name includes the path. Renders
   nothing when the repo's full name is unknown. */
"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

interface OpenOnGitHubProps {
  repoFullName: string | null;
  sha: string;
  path: string;
}

export function OpenOnGitHub({ repoFullName, sha, path }: OpenOnGitHubProps) {
  const t = useTranslations("onboarding");
  if (!repoFullName) return null;
  return (
    <a
      href={githubBlobUrl(repoFullName, sha, path)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("openLabel", { path })}
      style={s.link}
    >
      {t("open")}
      <Icon.ExternalLink size={12} aria-hidden />
    </a>
  );
}

export default OpenOnGitHub;

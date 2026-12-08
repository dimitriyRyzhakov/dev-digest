/* BriefFileRef — one `file[:line]` reference of the PR Brief (risk or Review
   focus item). A file of the PR opens Files changed at that file / line; a file
   only the blast map names opens on GitHub at the PR head SHA, like Blast
   radius caller links. Paths are model output: plain text, URL-encoded in links. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { githubBlobUrl } from "@/lib/github-urls";
import { formatRef, targetOf } from "./helpers";
import { s } from "./styles";

/** What a brief reference needs to navigate; built once by OverviewTab. */
export interface BriefNav {
  /** Paths of the PR's changed files. */
  prFiles: ReadonlySet<string>;
  /** "owner/repo"; null until the repo is loaded (GitHub links render as text). */
  repoFullName: string | null;
  headSha: string | null | undefined;
  onOpenFile: (file: string, line: number | null) => void;
}

export function BriefFileRef({ file, line, nav }: { file: string; line: number | null; nav: BriefNav }) {
  const t = useTranslations("brief");
  const text = formatRef(file, line);

  if (targetOf(file, nav.prFiles) === "diff") {
    return (
      <button
        type="button"
        className="mono"
        style={s.ref}
        title={text}
        aria-label={t("openInDiff", { ref: text })}
        onClick={() => nav.onOpenFile(file, line)}
      >
        <bdi dir="ltr">{text}</bdi>
      </button>
    );
  }
  if (!nav.repoFullName || !nav.headSha) {
    return (
      <span className="mono" style={s.plain} title={text}>
        <bdi dir="ltr">{text}</bdi>
      </span>
    );
  }
  return (
    <a
      className="mono"
      style={s.ref}
      href={githubBlobUrl(nav.repoFullName, nav.headSha, file, line ?? undefined)}
      target="_blank"
      rel="noopener noreferrer"
      title={text}
      aria-label={t("openOnGithub", { ref: text })}
    >
      <bdi dir="ltr">{text}</bdi>
    </a>
  );
}

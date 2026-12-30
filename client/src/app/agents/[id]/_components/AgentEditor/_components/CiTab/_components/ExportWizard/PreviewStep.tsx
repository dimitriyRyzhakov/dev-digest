"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { CiFile } from "@devdigest/shared";
import { PREVIEW_MAX_CHARS, WORKFLOW_MAX_CHARS, WORKFLOW_PATH } from "./constants";
import { s } from "./styles";

/** Step 2 — every exported file; only the workflow can be edited. */
export function PreviewStep({
  files,
  error,
  onRetry,
  workflow,
  onWorkflow,
  workflowError,
}: {
  files: CiFile[] | undefined;
  error: string | null;
  onRetry: () => void;
  workflow: string;
  onWorkflow: (text: string) => void;
  workflowError: string | null;
}) {
  const t = useTranslations("ci.exportWizard");
  const [path, setPath] = React.useState(WORKFLOW_PATH);

  if (error !== null) {
    return (
      <div role="alert">
        <p style={s.error}>{t("previewFailed", { message: error })}</p>
        <Button size="sm" icon="RefreshCw" onClick={onRetry}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (!files) return <p style={s.note}>{t("generating")}</p>;

  const contents = files.find((f) => f.path === path)?.contents ?? "";
  const editable = path === WORKFLOW_PATH;

  return (
    <>
      <div style={s.preview}>
        <div style={s.files}>
          <div style={s.filesTitle}>{t("filesToCreate")}</div>
          {files.map((f) => (
            <button
              key={f.path}
              type="button"
              aria-pressed={f.path === path}
              style={s.file(f.path === path)}
              onClick={() => setPath(f.path)}
            >
              <Icon.FileText size={14} style={s.fileIcon} aria-hidden="true" />
              <span className="mono" style={s.filePath}>
                {f.path}
              </span>
            </button>
          ))}
        </div>
        <div style={s.viewer}>
          <div style={s.viewerHead}>
            <span className="mono" style={s.filePath}>
              {path}
            </span>
            {editable && (
              <span style={s.right}>
                <Badge icon="Edit">{t("editable")}</Badge>
              </span>
            )}
          </div>
          {editable ? (
            <textarea
              className="mono"
              style={s.code}
              aria-label={path}
              aria-invalid={workflowError !== null}
              spellCheck={false}
              maxLength={WORKFLOW_MAX_CHARS}
              value={workflow}
              onChange={(e) => onWorkflow(e.target.value)}
            />
          ) : (
            <pre className="mono" style={s.code}>
              {contents.slice(0, PREVIEW_MAX_CHARS)}
            </pre>
          )}
          {!editable && contents.length > PREVIEW_MAX_CHARS && (
            <div style={{ ...s.note, ...s.shortened }}>{t("shortened", { count: PREVIEW_MAX_CHARS })}</div>
          )}
        </div>
      </div>
      {workflowError !== null && (
        <p role="alert" style={s.error}>
          {t("yamlError", { message: workflowError })}
        </p>
      )}
      <p style={s.note}>{t("contextNote")}</p>
    </>
  );
}

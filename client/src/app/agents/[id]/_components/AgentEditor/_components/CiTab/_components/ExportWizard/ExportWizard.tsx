/* ExportWizard — "Export to CI": Target → Preview → Configure → Install.
   The server generates every file; the wizard keeps only the user's choices. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useCiPreview, useCiTargetCheck, useExportCi } from "@/lib/hooks/ci";
import { useActiveRepo } from "@/lib/repo-context";
import { ConfigureStep } from "./ConfigureStep";
import { InstallStep } from "./InstallStep";
import { PreviewStep } from "./PreviewStep";
import { TargetStep } from "./TargetStep";
import { DEFAULT_CONFIG, STEPS, WORKFLOW_PATH, ZIP_FILE_NAME } from "./constants";
import { base64ToBytes, repoOptions, yamlError, type CiConfig, type InstallChoice } from "./helpers";
import { s } from "./styles";
import { useDialogFocus } from "./useDialogFocus";

function downloadZip(base64: string) {
  const url = URL.createObjectURL(new Blob([base64ToBytes(base64)], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = ZIP_FILE_NAME;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportWizard({
  agent,
  onlyRepos,
  onClose,
}: {
  agent: Agent;
  /** "Update CI config": choose only among these repositories. */
  onlyRepos?: string[];
  onClose: () => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, onClose);

  const [step, setStep] = React.useState(0);
  const [pickedRepo, setPickedRepo] = React.useState<string | null>(null);
  const [config, setConfig] = React.useState(DEFAULT_CONFIG);
  const [pendingConfig, setPendingConfig] = React.useState<CiConfig | null>(null);
  /** Workflow text edited by the user; `null` → the generated one. */
  const [editedWorkflow, setEditedWorkflow] = React.useState<string | null>(null);
  const [choice, setChoice] = React.useState<InstallChoice>("open_pr");

  const { repos: imported, activeRepo } = useActiveRepo();
  const repos = repoOptions(
    imported.map((r) => r.full_name),
    onlyRepos,
  );
  const preselected = repos.find((r) => r === activeRepo?.full_name) ?? repos[0] ?? null;
  const repo = pickedRepo ?? preselected;

  const target = useCiTargetCheck(agent.id, repo);
  const preview = useCiPreview(agent.id, repo && config.triggers.length > 0 ? { repo, ...config } : null);
  const exportCi = useExportCi(agent.id);

  const files = preview.data?.files;
  const generated = files?.find((f) => f.path === WORKFLOW_PATH)?.contents ?? "";
  const workflow = editedWorkflow ?? generated;
  const workflowError = editedWorkflow === null ? null : yamlError(editedWorkflow);
  const blockedBy = target.data?.blocked_by ?? null;

  const canContinue = [
    repo !== null && agent.provider === "openrouter" && !target.isFetching && !blockedBy,
    files !== undefined && !preview.isFetching && !preview.isError && workflowError === null,
    config.triggers.length > 0 && pendingConfig === null,
  ][step];

  const changeConfig = (next: CiConfig) => {
    if (editedWorkflow === null) setConfig(next);
    else setPendingConfig(next);
  };
  const confirmConfig = () => {
    if (pendingConfig) setConfig(pendingConfig);
    setEditedWorkflow(null);
    setPendingConfig(null);
  };
  const back = () => {
    setPendingConfig(null);
    exportCi.reset(); // the result belongs to the values that produced it
    setStep(step - 1);
  };
  const install = () => {
    if (repo === null) return;
    exportCi.mutate(
      { repo, ...config, action: choice, workflow: editedWorkflow },
      {
        onSuccess: (data) => {
          if (data.zip_base64) downloadZip(data.zip_base64);
        },
      },
    );
  };

  const footer = (
    <div style={s.footer}>
      {step > 0 && (
        <Button icon="ChevronLeft" onClick={back} disabled={exportCi.isPending}>
          {t("back")}
        </Button>
      )}
      {step < STEPS.length - 1 ? (
        <Button
          kind="primary"
          iconRight="ArrowRight"
          style={s.next}
          disabled={!canContinue}
          onClick={() => setStep(step + 1)}
        >
          {t("continue")}
        </Button>
      ) : (
        <Button kind="primary" icon="Check" style={s.next} loading={exportCi.isPending} onClick={install}>
          {exportCi.isPending ? t("installing") : t("install")}
        </Button>
      )}
    </div>
  );

  return (
    <div ref={dialogRef}>
      <Modal
        width={840}
        title={t("title")}
        subtitle={t("subtitle", { agentName: agent.name })}
        onClose={onClose}
        footer={footer}
      >
        <div style={s.stepper}>
          <ExportWizardSteps step={step} labels={STEPS.map((k) => t(`steps.${k}`))} />
        </div>
        <div style={s.body}>
          {step === 0 && (
            <TargetStep
              agent={agent}
              repos={repos}
              repo={repo}
              onRepo={setPickedRepo}
              checking={target.isFetching}
              blockedBy={blockedBy}
              checkError={target.error?.message ?? null}
            />
          )}
          {step === 1 && (
            <PreviewStep
              files={files}
              error={preview.error?.message ?? null}
              onRetry={() => void preview.refetch()}
              workflow={workflow}
              onWorkflow={(text) => setEditedWorkflow(text === generated ? null : text)}
              workflowError={workflowError}
            />
          )}
          {step === 2 && (
            <ConfigureStep
              config={config}
              onChange={changeConfig}
              confirming={pendingConfig !== null}
              onConfirm={confirmConfig}
              onCancel={() => setPendingConfig(null)}
            />
          )}
          {step === 3 && repo !== null && (
            <InstallStep
              repo={repo}
              fileCount={files?.length ?? 0}
              choice={choice}
              onChoice={setChoice}
              prUrl={exportCi.data?.pr_url ?? null}
              error={exportCi.error?.message ?? null}
            />
          )}
        </div>
      </Modal>
    </div>
  );
}

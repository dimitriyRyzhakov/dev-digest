import type { IconName } from "@devdigest/ui";
import type { CiTarget, CiTrigger } from "@devdigest/shared";
import type { CiConfig, PostAs } from "./helpers";

/** Wizard steps in order; labels resolve under `ci.exportWizard.steps`. */
export const STEPS = ["target", "preview", "configure", "install"] as const;

/** Only GitHub Actions can be exported today; the others are "coming soon". */
export const TARGETS: readonly { key: CiTarget; icon: IconName; available: boolean }[] = [
  { key: "gha", icon: "Workflow", available: true },
  { key: "circle", icon: "RefreshCw", available: false },
  { key: "jenkins", icon: "Settings", available: false },
  { key: "cli", icon: "Command", available: false },
];

export const TRIGGERS: readonly CiTrigger[] = ["opened", "synchronize", "reopened"];

export const POST_AS: readonly PostAs[] = ["github_review", "pr_comment", "none"];

export const DEFAULT_CONFIG: CiConfig = {
  triggers: ["opened", "synchronize"],
  post_as: "github_review",
};

/** The one editable file of the export. */
export const WORKFLOW_PATH = ".github/workflows/devdigest-review.yml";

/** Same limit as `CiExportInput.workflow`. */
export const WORKFLOW_MAX_CHARS = 64 * 1024;

/** The bundled runner is megabytes long; show only its start. */
export const PREVIEW_MAX_CHARS = 20_000;

export const ZIP_FILE_NAME = "devdigest-ci.zip";

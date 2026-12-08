/* RunStepsList — numbered shell commands with a Copy button each (AC-39). Copy
   puts the exact command text on the clipboard (never the comment) and the
   button shows a visible "Copied" state (AC-40). Commands are plain text. */
"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { TourRunStep } from "@devdigest/shared";
import { s } from "./styles";

interface RunStepsListProps {
  items: TourRunStep[];
  /** Index of the step whose command was just copied. */
  copiedIndex: number | null;
  onCopy: (index: number, command: string) => void;
}

export function RunStepsList({ items, copiedIndex, onCopy }: RunStepsListProps) {
  const t = useTranslations("onboarding.run");
  return (
    <ol style={s.list}>
      {items.map((step, i) => {
        const copied = copiedIndex === i;
        return (
          // Stored list, never reordered; a command may repeat.
          <li key={`${i}:${step.command}`} style={s.row}>
            <span style={s.num} aria-hidden>
              {i + 1}
            </span>
            <code className="mono" style={s.command}>
              {step.command}
              {step.comment && <span style={s.comment}> # {step.comment}</span>}
            </code>
            <button
              type="button"
              style={s.copy}
              aria-label={t("copyLabel", { n: i + 1 })}
              title={t("copyLabel", { n: i + 1 })}
              onClick={() => onCopy(i, step.command)}
            >
              {copied ? <Icon.Check size={14} aria-hidden /> : <Icon.Copy size={14} aria-hidden />}
              {copied && <span style={s.copied}>{t("copied")}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export default RunStepsList;

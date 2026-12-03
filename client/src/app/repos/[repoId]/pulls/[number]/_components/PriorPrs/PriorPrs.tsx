/* PriorPrs — collapsible list of earlier merged PRs that touched the same files
   (GET /pulls/:id/history). Titles, authors and notes are author-controlled
   text from GitHub: rendered as plain text only. Hidden when there is none. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import { usePrHistory } from "@/lib/hooks/reviews";
import { shortDate } from "./helpers";
import { s } from "./styles";

export function PriorPrs({ prId }: { prId: string }) {
  const t = useTranslations("blast.prior");
  const { data } = usePrHistory(prId);
  const [open, setOpen] = React.useState(false);
  const history = data?.history ?? [];
  if (history.length === 0) return null;

  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <section style={s.section} data-testid="prior-prs">
      <button type="button" style={s.toggle} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Chevron size={14} />
        <Icon.History size={13} />
        {t("title")}
        <Badge>{history.length}</Badge>
      </button>
      {open && (
        <ul style={s.list}>
          {history.map((h) => (
            <li key={h.pr_number} style={s.item}>
              <span style={s.title}>
                <span className="mono" style={s.number}>
                  #{h.pr_number}
                </span>
                {h.title}
              </span>
              <span style={s.byline}>
                {t("byline", { author: h.author, date: shortDate(h.merged_at), files: h.files_overlap.length })}
              </span>
              {h.notes && <span style={s.notes}>{h.notes}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ReviewFocusList — the PR Brief's "read these first" list: `file:line — reason`
   in the stored order (most important first). A click on the reference opens
   the file (Files changed or GitHub, see BriefFileRef). Model output, plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import { BriefFileRef, type BriefNav } from "../BriefFileRef";
import { FOCUS_BULLET, FOCUS_SEPARATOR } from "./constants";
import { s } from "./styles";

export function ReviewFocusList({ items, nav }: { items: ReviewFocusItem[]; nav: BriefNav }) {
  const t = useTranslations("brief");
  return (
    <section style={s.card} aria-label={t("reviewFocus")}>
      <div style={s.label}>
        <Icon.ListChecks size={13} />
        {t("reviewFocus")}
        {items.length > 0 && (
          <span className="tnum" style={s.count}>
            {items.length}
          </span>
        )}
      </div>
      {items.length === 0 ? (
        <span style={s.empty}>{t("noFocus")}</span>
      ) : (
        <ol style={s.list}>
          {items.map((it, i) => (
            <li key={`${i}:${it.file}:${it.line ?? ""}`} style={s.item}>
              <span aria-hidden style={s.bullet}>
                {FOCUS_BULLET}
              </span>
              {/* One inline line `file:line — reason` that wraps as text (design 1/4). */}
              <span style={s.line}>
                <BriefFileRef file={it.file} line={it.line} nav={nav} />{" "}
                <span aria-hidden style={s.dash}>
                  {FOCUS_SEPARATOR}
                </span>{" "}
                {it.reason}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

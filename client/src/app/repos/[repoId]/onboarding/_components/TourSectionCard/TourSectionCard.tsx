/* TourSectionCard — one collapsible tour section (AC-33): icon + title, a
   "Copy link to <section>" button (AC-56) and a collapse toggle (button with
   aria-expanded / aria-controls, so mouse and keyboard both work). Shows
   "index incomplete: <reason>" (AC-50) and the section's empty text (AC-52). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import type { TourSectionId } from "@devdigest/shared";
import { s } from "./styles";

interface SectionNotes {
  incomplete_reason: string | null;
  empty_reason: "model_required" | null;
}

interface TourSectionCardProps {
  id: TourSectionId;
  anchor: string;
  icon: IconName;
  notes: SectionNotes;
  empty: boolean;
  open: boolean;
  onToggle: () => void;
  link: { copied: boolean; onCopy: () => void };
  children?: React.ReactNode;
}

export function TourSectionCard({ id, anchor, icon, notes, empty, open, onToggle, link, children }: TourSectionCardProps) {
  const t = useTranslations("onboarding");
  const title = t(`sections.${id}`);
  const bodyId = `${anchor}-body`;
  const SectionIcon = Icon[icon];
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  const LinkIcon = link.copied ? Icon.Check : Icon.Link;

  return (
    <section id={anchor} aria-labelledby={`${anchor}-title`} style={s.card}>
      <div style={s.head}>
        <span style={s.iconBox} aria-hidden>
          <SectionIcon size={16} />
        </span>
        <h2 id={`${anchor}-title`} style={s.title}>
          {title}
        </h2>
        <button
          type="button"
          style={s.iconBtn}
          aria-label={t("card.copyLink", { section: title })}
          title={t("card.copyLink", { section: title })}
          onClick={link.onCopy}
        >
          <LinkIcon size={14} />
          {link.copied && <span style={s.copied}>{t("card.linkCopied")}</span>}
        </button>
        <button
          type="button"
          style={s.iconBtn}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={t(open ? "card.collapse" : "card.expand", { section: title })}
          onClick={onToggle}
        >
          <Chevron size={16} />
        </button>
      </div>
      <div id={bodyId} hidden={!open} style={s.body}>
        {notes.incomplete_reason && (
          <p role="note" style={s.incomplete}>
            {t("card.incomplete", { reason: notes.incomplete_reason })}
          </p>
        )}
        {empty ? (
          <p style={s.empty}>{notes.empty_reason === "model_required" ? t("card.modelRequired") : t(`empty.${id}`)}</p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

export default TourSectionCard;

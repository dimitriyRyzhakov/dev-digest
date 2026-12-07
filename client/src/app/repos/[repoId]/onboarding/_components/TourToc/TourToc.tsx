/* TourToc — "On this page": the five section anchors, the one in view marked
   with aria-current (AC-32). Clicking expands the section before the jump. */
"use client";

import { useTranslations } from "next-intl";
import type { TourSectionId } from "@devdigest/shared";
import { s } from "./styles";

interface TourTocProps {
  ids: readonly TourSectionId[];
  active: TourSectionId | undefined;
  anchorOf: (id: TourSectionId) => string;
  onSelect: (id: TourSectionId) => void;
}

export function TourToc({ ids, active, anchorOf, onSelect }: TourTocProps) {
  const t = useTranslations("onboarding");
  return (
    <nav aria-labelledby="tour-toc-title" style={s.nav}>
      <h2 id="tour-toc-title" style={s.title}>
        {t("toc.title")}
      </h2>
      <ul style={s.list}>
        {ids.map((id) => {
          const current = id === active;
          return (
            <li key={id}>
              <a
                href={`#${anchorOf(id)}`}
                aria-current={current ? "location" : undefined}
                style={s.link(current)}
                onClick={() => onSelect(id)}
              >
                {t(`sections.${id}`)}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default TourToc;

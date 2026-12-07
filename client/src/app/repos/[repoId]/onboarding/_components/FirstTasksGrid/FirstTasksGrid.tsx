/* FirstTasksGrid — up to 3 task cards: title, monospace path and a complexity
   badge whose text names the level next to its colour (AC-42, NFR-6). Long
   titles and paths wrap inside the card (AC-43). */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { TourFirstTask } from "@devdigest/shared";
import { InlineCodeText } from "../InlineCodeText";
import { COMPLEXITY_TONE } from "./constants";
import { s } from "./styles";

export function FirstTasksGrid({ items }: { items: TourFirstTask[] }) {
  const t = useTranslations("onboarding.tasks");
  return (
    <ul style={s.grid}>
      {items.map((task, i) => {
        const tone = COMPLEXITY_TONE[task.complexity];
        return (
          // Stored list, never reordered.
          <li key={`${i}:${task.title}`} style={s.card}>
            <span style={s.title}>
              <InlineCodeText text={task.title} />
            </span>
            <span className="mono" style={s.path}>
              {task.path}
            </span>
            <Badge color={tone.c} bg={tone.bg} dot style={s.badge}>
              {t(`complexity.${task.complexity}`)}
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}

export default FirstTasksGrid;

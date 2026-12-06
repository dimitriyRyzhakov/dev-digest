/* DocList — the scanned docs of the repo: file name, folder and category badge
   per row (paths are untrusted, rendered as text), the selected row highlighted,
   and the "<N> files · last scanned …" / "Showing 500 of <total>" footer. */
"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { ProjectDocList } from "@devdigest/shared";
import { CATEGORY_COLORS, splitPath } from "@/components/project-docs-picker";
import { s } from "./styles";

export function DocList({
  list,
  selected,
  onSelect,
}: {
  list: ProjectDocList;
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("context");
  const tc = useTranslations("context.category");
  const format = useFormatter();
  const capped = list.total_found > list.docs.length;

  return (
    <>
      <ul style={s.list}>
        {list.docs.map((doc) => {
          const { name, folder } = splitPath(doc.path);
          const active = doc.path === selected;
          return (
            <li key={doc.path}>
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                title={doc.path}
                onClick={() => onSelect(doc.path)}
                style={s.row(active)}
              >
                <Icon.FileText size={14} style={s.icon} />
                <span style={s.text}>
                  <span className="mono" style={s.name}>
                    {name}
                  </span>
                  {folder && (
                    <span className="mono" style={s.folder}>
                      {folder}
                    </span>
                  )}
                </span>
                <Badge color={CATEGORY_COLORS[doc.category].color} bg={CATEGORY_COLORS[doc.category].bg}>
                  {tc(doc.category)}
                </Badge>
              </button>
            </li>
          );
        })}
      </ul>
      <div style={s.footer}>
        {capped && <div>{t("capped", { shown: list.docs.length, total: list.total_found })}</div>}
        <div>
          {t("footer", {
            count: list.total_found,
            when: list.scanned_at ? format.relativeTime(new Date(list.scanned_at)) : "—",
          })}
        </div>
      </div>
    </>
  );
}

export default DocList;

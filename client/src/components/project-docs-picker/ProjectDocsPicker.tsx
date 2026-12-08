/* ProjectDocsPicker — attach repo docs to an agent or a skill, in send order.
   Attached rows first (drag-and-drop or up / down buttons), then the rest of
   the scan; tick / untick saves the full ordered list through `onChange`.
   Agent tabs also pass the docs inherited from linked skills (read-only rows,
   "via <skill>"). Tokens, total and warnings come from the server's send plan,
   i.e. what a run would send for the last scanned text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Modal } from "@devdigest/ui";
import type { InheritedProjectDoc, ProjectDoc, SkillProjectContext } from "@devdigest/shared";
import { PREVIEW_WIDTH } from "./constants";
import {
  attachCounts,
  buildRows,
  matchesFilter,
  moveAttached,
  planWarnings,
  rowTokens,
  splitPath,
  toggleAttached,
} from "./helpers";
import { DocPreviewBody } from "./_components/DocPreviewBody";
import { DocRow, type RowReorder } from "./_components/DocRow";
import { s } from "./styles";

/** Agent or skill context as returned by the API (agents add `inherited`). */
export type PickerContext = SkillProjectContext & { inherited?: InheritedProjectDoc[] };

export function ProjectDocsPicker({
  repoId,
  docs,
  context,
  saving,
  onChange,
}: {
  repoId: string;
  docs: ProjectDoc[];
  context: PickerContext;
  saving: boolean;
  /** The full ordered list of attached paths after a change. */
  onChange: (paths: string[]) => void;
}) {
  const t = useTranslations("context.picker");
  const [filter, setFilter] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);

  const { attached, plan, inherited = [] } = context;
  const rows = buildRows(docs, attached, context.missing);
  const planByPath = new Map(plan.map((e) => [e.path, e]));
  const counts = attachCounts(attached, inherited);
  const warnings = planWarnings(plan);
  // Reordering a filtered subset is ambiguous — only on the full list.
  const canReorder = filter.trim() === "" && !saving;
  const visible = rows.filter((r) => matchesFilter(r.path, filter));

  const change = (next: string[]) => {
    if (next !== attached) onChange(next);
  };
  const reorderFor = (index: number): RowReorder | null => {
    if (index < 0) return null;
    const move = (to: number) => () => change(moveAttached(attached, index, to));
    return {
      up: canReorder && index > 0 ? move(index - 1) : undefined,
      down: canReorder && index < attached.length - 1 ? move(index + 1) : undefined,
      dragging: dragFrom === index,
      drag: {
        draggable: canReorder,
        onDragStart: (e) => {
          setDragFrom(index);
          e.dataTransfer.effectAllowed = "move";
        },
        onDragOver: (e) => {
          if (dragFrom !== null) e.preventDefault();
        },
        onDrop: (e) => {
          e.preventDefault();
          if (dragFrom !== null) change(moveAttached(attached, dragFrom, index));
          setDragFrom(null);
        },
        onDragEnd: () => setDragFrom(null),
      },
    };
  };

  return (
    <div>
      <div style={s.header}>
        <Badge color="var(--accent-text)" bg="var(--accent-bg)">
          {t("attachedCount", { attached: attached.length, total: docs.length })}
        </Badge>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("filter")}
            aria-label={t("filter")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{t("orderHint")}</p>

      {rows.length === 0 ? (
        <p style={s.hint}>{t("noDocs")}</p>
      ) : (
        <ul style={s.list}>
          {visible.map((row) => (
            <DocRow
              key={row.path}
              row={row}
              tokens={rowTokens(row, planByPath)}
              sentOnce={(counts.get(row.path) ?? 0) > 1}
              reorder={reorderFor(row.attachIndex)}
              onToggle={(checked) => change(toggleAttached(attached, row.path, checked))}
              onPreview={() => setPreviewPath(row.path)}
            />
          ))}
        </ul>
      )}
      {rows.length > 0 && visible.length === 0 && <p style={s.hint}>{t("noMatch")}</p>}

      {inherited.length > 0 && (
        <>
          <h3 style={s.sectionLabel}>{t("inheritedTitle")}</h3>
          <ul style={s.list}>
            {inherited.map((d) => (
              <li key={`${d.skill_id}:${d.path}`} data-testid="inherited-row" style={s.row(false, true)}>
                <span className="mono" style={s.name}>
                  {splitPath(d.path).name}
                </span>
                <span className="mono" style={s.folder}>
                  {splitPath(d.path).folder}
                </span>
                <span style={{ flex: 1 }} />
                <span style={s.meta}>{t("via", { skill: d.skill_name })}</span>
                {(counts.get(d.path) ?? 0) > 1 && <span style={s.meta}>{t("sentOnce")}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {(warnings.truncated.length > 0 || warnings.skipped.length > 0) && (
        <ul style={s.warnings} role="status">
          {warnings.truncated.map((path) => (
            <li key={`t:${path}`} style={s.warning}>
              {t("warnTruncated", { path })}
            </li>
          ))}
          {warnings.skipped.map(({ path, reason }) => (
            <li key={`s:${path}`} style={s.warning}>
              {t("warnSkipped", { path, reason: t(`skipReason.${reason}`) })}
            </li>
          ))}
        </ul>
      )}

      <div style={s.footer}>
        <span className="mono" style={s.total}>
          {t("total", { count: context.total_tokens })}
        </span>
        <span style={s.note}>{t("footerNote")}</span>
      </div>

      {previewPath && (
        <Modal width={PREVIEW_WIDTH} title={<span className="mono">{previewPath}</span>} onClose={() => setPreviewPath(null)}>
          <div style={s.modalBody}>
            <DocPreviewBody repoId={repoId} path={previewPath} />
          </div>
        </Modal>
      )}
    </div>
  );
}

export default ProjectDocsPicker;

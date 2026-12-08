/* DocRow — one picker row: drag handle · checkbox · file name + folder ·
   labels (tokens, missing, sent once) · category badge · up / down · Preview.
   Paths are untrusted and rendered only as text. */
"use client";

import type React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, Icon } from "@devdigest/ui";
import { CATEGORY_COLORS } from "../../constants";
import { splitPath, type PickerRow } from "../../helpers";
import { s } from "../../styles";

export interface RowReorder {
  /** Undefined when the row can't move that way. */
  up?: () => void;
  down?: () => void;
  drag: Pick<React.HTMLAttributes<HTMLLIElement>, "onDragStart" | "onDragOver" | "onDrop" | "onDragEnd"> & {
    draggable: boolean;
  };
  dragging: boolean;
}

export function DocRow({
  row,
  tokens,
  sentOnce,
  reorder,
  onToggle,
  onPreview,
}: {
  row: PickerRow;
  tokens: number | null;
  sentOnce: boolean;
  /** Null for rows that are not attached (nothing to reorder). */
  reorder: RowReorder | null;
  onToggle: (checked: boolean) => void;
  onPreview: () => void;
}) {
  const t = useTranslations("context.picker");
  const tc = useTranslations("context.category");
  const { name, folder } = splitPath(row.path);
  const category = row.doc?.category;
  const canDrag = reorder?.drag.draggable ?? false;

  return (
    <li data-testid="doc-row" {...reorder?.drag} draggable={canDrag} style={s.row(reorder?.dragging ?? false, false)}>
      <span aria-hidden title={t("dragHandle", { name })} style={s.handle(canDrag)}>
        <Icon.Menu size={15} />
      </span>
      <Checkbox
        checked={row.attached}
        onChange={onToggle}
        label={
          <span style={s.nameWrap}>
            <span className="mono" style={s.name}>
              {name}
            </span>
            {folder && (
              <span className="mono" style={s.folder}>
                {folder}
              </span>
            )}
          </span>
        }
      />
      <span style={{ flex: 1 }} />
      {row.missing && (
        <span style={s.missing} title={t("missingHint")}>
          {t("missing")}
        </span>
      )}
      {sentOnce && <span style={s.meta}>{t("sentOnce")}</span>}
      {tokens != null && <span style={s.meta}>{t("tokens", { count: tokens })}</span>}
      {category && (
        <Badge color={CATEGORY_COLORS[category].color} bg={CATEGORY_COLORS[category].bg}>
          {tc(category)}
        </Badge>
      )}
      {reorder && (
        <>
          <button
            type="button"
            aria-label={t("moveUp", { name: row.path })}
            title={t("moveUp", { name: row.path })}
            disabled={!reorder.up}
            onClick={reorder.up}
            style={s.moveBtn}
          >
            <Icon.ArrowUp size={13} />
          </button>
          <button
            type="button"
            aria-label={t("moveDown", { name: row.path })}
            title={t("moveDown", { name: row.path })}
            disabled={!reorder.down}
            onClick={reorder.down}
            style={s.moveBtn}
          >
            <Icon.ArrowDown size={13} />
          </button>
        </>
      )}
      {!row.missing && (
        <Button kind="secondary" size="sm" icon="Eye" aria-label={t("previewLabel", { name: row.path })} onClick={onPreview}>
          {t("preview")}
        </Button>
      )}
    </li>
  );
}

export default DocRow;

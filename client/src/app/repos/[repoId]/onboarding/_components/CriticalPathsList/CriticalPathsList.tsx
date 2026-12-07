/* CriticalPathsList — "<path> — <reason>" rows with Open on GitHub (AC-37).
   Paths are repository content: plain text, wrapped instead of overflowing (AC-43). */
"use client";

import { Icon } from "@devdigest/ui";
import type { TourCriticalPath } from "@devdigest/shared";
import { InlineCodeText } from "../InlineCodeText";
import { OpenOnGitHub } from "../OpenOnGitHub";
import { s } from "./styles";

interface CriticalPathsListProps {
  items: TourCriticalPath[];
  repoFullName: string | null;
  sha: string;
}

export function CriticalPathsList({ items, repoFullName, sha }: CriticalPathsListProps) {
  return (
    <ul style={s.list}>
      {items.map((item, i) => (
        // Stored list, never reordered; a path may repeat.
        <li key={`${i}:${item.path}`} style={s.row}>
          <Icon.FileText size={14} style={s.icon} aria-hidden />
          <span style={s.text}>
            <span className="mono" style={s.path}>
              {item.path}
            </span>
            {item.reason && (
              <span style={s.reason}>
                {" — "}
                <InlineCodeText text={item.reason} />
              </span>
            )}
          </span>
          <OpenOnGitHub repoFullName={repoFullName} sha={sha} path={item.path} />
        </li>
      ))}
    </ul>
  );
}

export default CriticalPathsList;

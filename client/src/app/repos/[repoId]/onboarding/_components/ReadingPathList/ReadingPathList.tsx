/* ReadingPathList — numbered steps: file path + one-line "why" (AC-41), with
   Open on GitHub (AC-38). Paths are repository content: plain text. */
"use client";

import type { TourReadingStep } from "@devdigest/shared";
import { InlineCodeText } from "../InlineCodeText";
import { OpenOnGitHub } from "../OpenOnGitHub";
import { s } from "./styles";

interface ReadingPathListProps {
  items: TourReadingStep[];
  repoFullName: string | null;
  sha: string;
}

export function ReadingPathList({ items, repoFullName, sha }: ReadingPathListProps) {
  return (
    <ol style={s.list}>
      {items.map((item, i) => (
        // Stored list, never reordered; a path may repeat.
        <li key={`${i}:${item.path}`} style={s.row}>
          <span style={s.num} aria-hidden>
            {i + 1}
          </span>
          <span style={s.text}>
            <span className="mono" style={s.path}>
              {item.path}
            </span>
            {item.why && (
              <span style={s.why}>
                <InlineCodeText text={item.why} />
              </span>
            )}
          </span>
          <OpenOnGitHub repoFullName={repoFullName} sha={sha} path={item.path} />
        </li>
      ))}
    </ol>
  );
}

export default ReadingPathList;

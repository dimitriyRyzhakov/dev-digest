/* Pure helpers for the Onboarding Tour page (L1): anchors, share URLs,
   staleness, banners, empty sections. No React, no i18n runtime. */

import type { TourSectionId, TourSections } from "@devdigest/shared";
import { SECTION_IDS } from "./constants";

/** URL fragment of a section: `critical_paths` → `critical-paths`. */
export function sectionAnchor(id: TourSectionId): string {
  return id.replace(/_/g, "-");
}

/** Section named by a URL hash (`#critical-paths`), or null. */
export function sectionFromHash(hash: string): TourSectionId | null {
  const anchor = hash.replace(/^#/, "");
  return SECTION_IDS.find((id) => sectionAnchor(id) === anchor) ?? null;
}

/** Local URL of the tour page, optionally pointing at one section. */
export function tourUrl(loc: { origin: string; pathname: string }, id?: TourSectionId): string {
  const base = `${loc.origin}${loc.pathname}`;
  return id ? `${base}#${sectionAnchor(id)}` : base;
}

/** Run-step index from a `useCopy` key (`step:2` → 2), else null. */
export function stepFromCopyKey(key: string | null): number | null {
  const m = key ? /^step:(\d+)$/.exec(key) : null;
  return m ? Number(m[1]) : null;
}

/** True when a section has nothing to show (AC-52). */
export function isSectionEmpty(sections: TourSections, id: TourSectionId): boolean {
  if (id === "architecture") {
    const a = sections.architecture;
    return !a.prose && !a.diagram && a.stack.length === 0 && a.top_level.length === 0;
  }
  return sections[id].items.length === 0;
}

/** `acme/payments-api` → `payments-api`. */
export function repoShortName(fullName: string): string {
  return fullName.slice(fullName.lastIndexOf("/") + 1) || fullName;
}

/** A new set with `id` added or removed. */
export function toggled<T>(set: ReadonlySet<T>, id: T): Set<T> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

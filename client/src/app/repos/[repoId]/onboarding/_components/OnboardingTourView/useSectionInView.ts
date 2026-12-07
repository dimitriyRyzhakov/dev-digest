/* useSectionInView — which tour section is in view (TOC highlight, AC-32).
   Observes the section cards against the viewport (ancestor clipping by the
   app's scrolling <main> applies); the topmost visible section wins. */
"use client";

import React from "react";
import type { TourSectionId } from "@devdigest/shared";
import { sectionAnchor } from "./helpers";

export function useSectionInView(ids: readonly TourSectionId[], enabled: boolean): TourSectionId | undefined {
  const [active, setActive] = React.useState<TourSectionId | undefined>(ids[0]);

  React.useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        const first = ids.find((id) => visible.has(sectionAnchor(id)));
        if (first) setActive(first);
      },
      { rootMargin: "0px 0px -55% 0px" },
    );
    for (const id of ids) {
      const el = document.getElementById(sectionAnchor(id));
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids, enabled]);

  return active;
}

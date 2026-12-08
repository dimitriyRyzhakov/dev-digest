/* useHashSection — when the page opens with a section anchor (`#critical-paths`),
   expand that section and scroll to it once the tour is rendered (AC-57). */
"use client";

import React from "react";
import type { TourSectionId } from "@devdigest/shared";
import { sectionAnchor, sectionFromHash } from "./helpers";

export function useHashSection(ready: boolean, expand: (id: TourSectionId) => void) {
  const expandRef = React.useRef(expand);
  React.useEffect(() => {
    expandRef.current = expand;
  });

  React.useEffect(() => {
    if (!ready) return;
    const id = sectionFromHash(window.location.hash);
    if (!id) return;
    expandRef.current(id);
    const frame = requestAnimationFrame(() => {
      document.getElementById(sectionAnchor(id))?.scrollIntoView?.({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready]);
}

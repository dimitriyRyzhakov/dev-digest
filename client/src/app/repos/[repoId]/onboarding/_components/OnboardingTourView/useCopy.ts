/* useCopy — clipboard write with a short-lived "Copied" state, keyed so one page
   can track several Copy buttons (share, section links, run steps). */
"use client";

import React from "react";

const RESET_MS = 1500;

export function useCopy() {
  const [copied, setCopied] = React.useState<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  React.useEffect(() => () => clearTimeout(timer.current), []);

  const copy = React.useCallback((key: string, text: string) => {
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clipboard) return;
    clipboard.writeText(text).then(
      () => {
        clearTimeout(timer.current);
        setCopied(key);
        timer.current = setTimeout(() => setCopied(null), RESET_MS);
      },
      () => {
        /* denied / insecure context: no "Copied" state */
      },
    );
  }, []);

  return { copied, copy };
}

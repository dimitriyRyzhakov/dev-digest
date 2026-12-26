import React from "react";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select, textarea";

/**
 * Focus handling the UI-kit Modal lacks: takes focus on open, keeps Tab inside
 * `ref`, closes on Escape and returns focus on close. It listens on `document`,
 * because focus drops to <body> when the focused button disappears with a step.
 */
export function useDialogFocus(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  React.useEffect(() => {
    const opener = document.activeElement;
    ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [ref]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const root = ref.current;
      if (e.key !== "Tab" || !root) return;
      const items = root.querySelectorAll<HTMLElement>(FOCUSABLE);
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !root.contains(active);
      if (e.shiftKey && (outside || active === first)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ref, onClose]);
}

"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessibility behaviour for a modal dialog:
 *  - Escape closes it
 *  - Tab / Shift+Tab stay inside it (focus trap)
 *  - focus moves into it on open and returns to the opener on close
 *
 * Attach the returned ref to the dialog card and give that element
 * role="dialog" aria-modal="true" and an aria-label / aria-labelledby.
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(
  onClose: () => void,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!enabled) return;
    const node = ref.current;
    const opener = document.activeElement as HTMLElement | null;

    if (node && !node.contains(document.activeElement)) {
      const first = node.querySelector<HTMLElement>("[autofocus]") ?? node.querySelector<HTMLElement>(FOCUSABLE);
      if (first) first.focus();
      else {
        if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
        node.focus();
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el) return;
      // Only the top-most dialog reacts (Escape and the focus trap), so a
      // confirmation stacked on another modal doesn't fight it for focus.
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (dialogs.length > 0 && dialogs[dialogs.length - 1] !== el) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (n) => n.offsetParent !== null || n === document.activeElement,
      );
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [enabled]);

  return ref;
}

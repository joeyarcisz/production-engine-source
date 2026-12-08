import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal-overlay accessibility behavior, extracted from a lightbox in the
 * since-removed rentals feature so the admin production selectors share one
 * keyboard contract:
 *   - Escape closes the dialog.
 *   - Tab is trapped inside the dialog (wraps at both ends).
 *   - Background scroll is locked while open.
 *   - Focus is restored to whatever was focused before the dialog opened.
 *
 * Initial focus is left to the caller (the selectors autofocus their search
 * input); we only pull focus into the dialog if nothing inside it is focused
 * yet. onClose is read through a ref so an unstable inline handler does not
 * re-run the effect and thrash the scroll lock / focus restore.
 */
export function useDialogA11y(
  dialogRef: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  // Keep the latest onClose in a ref so the listener effect can read it without
  // depending on onClose (an unstable inline handler would otherwise re-run the
  // effect every render and thrash the scroll lock / focus restore). The ref is
  // synced in an effect, not during render, per react-hooks rules.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKey);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Only steal focus if the caller has not already placed it inside the
    // dialog (the selectors autofocus their search input).
    if (!dialogRef.current?.contains(document.activeElement)) {
      dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
    }

    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = originalOverflow;
      previouslyFocused?.focus?.();
    };
  }, [dialogRef]);
}

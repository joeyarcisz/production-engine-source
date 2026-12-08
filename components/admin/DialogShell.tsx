"use client";

/**
 * Shared accessible dialog wrapper for GLM admin modals and drawers.
 *
 * Implements the WAI-ARIA dialog (modal) pattern:
 * - `role="dialog"` + `aria-modal="true"`
 * - `aria-labelledby` wired to a caller-supplied title id
 * - Escape key dismissal
 * - Focus trap that keeps Tab/Shift-Tab inside the panel
 * - Restores focus to the previously focused element on close
 * - Optional backdrop click-to-close
 *
 * Two layout variants are supported:
 *
 * - `variant="modal"` (default): centered, capped-width panel with a labeled
 *   close button next to the title. Pass `hideChrome` to suppress the
 *   auto-rendered title bar so the caller can render its own header inside
 *   `children` (the accessible title is still wired to `aria-labelledby` via
 *   a visually-hidden heading).
 *
 * - `variant="drawer"`: full-height side panel that slides in from the right
 *   or left. The caller renders the entire panel body (header, content, etc.)
 *   through `children` so the existing visual layout is preserved. The
 *   wrapper supplies the backdrop, role/aria attributes, focus trap, and
 *   Escape handler. Pass `align="left"` to anchor the drawer to the left
 *   edge instead of the default right.
 */
import { useCallback, useEffect, useId, useRef } from "react";

type DialogVariant = "modal" | "drawer";
type DrawerAlign = "left" | "right";

interface DialogShellProps {
  open: boolean;
  onClose: () => void;
  /** Plain-string label rendered as the dialog title and wired to aria-labelledby. */
  title: string;
  /** Optional small line below the title. Modal variant only. */
  description?: string;
  /** Optional override for the visible close-button label. Defaults to "Close dialog". Modal variant only. */
  closeLabel?: string;
  /** Suppress the backdrop click-to-close behavior when the surface is destructive. */
  disableBackdropClose?: boolean;
  /** Panel size cap. Defaults to `max-w-xl` for modals and `max-w-2xl` for drawers. */
  maxWidthClass?: string;
  /**
   * Tailwind z-index utility for the overlay container. Defaults to `z-50`.
   * Override (e.g. `z-[60]`) when the dialog must layer above other fixed or
   * sticky surfaces that already sit at `z-50`.
   */
  zIndexClass?: string;
  /** Layout variant. Defaults to `"modal"`. */
  variant?: DialogVariant;
  /** Drawer slide origin. Defaults to `"right"`. Drawer variant only. */
  align?: DrawerAlign;
  /**
   * Suppress the auto-rendered title bar + close button so the caller can
   * render its own header inside `children`. The accessible title is still
   * wired to `aria-labelledby` via a visually-hidden heading. Modal variant
   * only. Defaults to `false`.
   */
  hideChrome?: boolean;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export default function DialogShell({
  open,
  onClose,
  title,
  description,
  closeLabel,
  disableBackdropClose,
  maxWidthClass,
  zIndexClass,
  variant = "modal",
  align = "right",
  hideChrome = false,
  children,
}: DialogShellProps) {
  const zClass = zIndexClass ?? "z-50";
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  // Escape handler.
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        handleClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, handleClose]);

  // Focus trap + initial focus + focus restore.
  useEffect(() => {
    if (!open) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;

    // Defer to next tick so children render before we query focusables.
    const id = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const first = focusables[0];
      if (first) {
        first.focus();
      } else {
        panel.focus();
      }
    }, 0);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(id);
      window.removeEventListener("keydown", onKeyDown);
      const previous = previouslyFocusedRef.current;
      if (previous && typeof previous.focus === "function") {
        previous.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  function onBackdropClick(event: React.MouseEvent<HTMLDivElement>) {
    if (disableBackdropClose) return;
    if (event.target === event.currentTarget) {
      handleClose();
    }
  }

  if (variant === "drawer") {
    const widthCap = maxWidthClass ?? "max-w-2xl";
    const justify = align === "left" ? "justify-start" : "justify-end";
    return (
      <div
        className={`fixed inset-0 ${zClass} flex ${justify} bg-black/65`}
        onMouseDown={onBackdropClick}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={`relative h-full w-full ${widthCap} overflow-y-auto bg-[#0d0d0d] shadow-2xl ${align === "left" ? "border-r" : "border-l"} border-card-border`}
        >
          {/* Visually-hidden title so screen readers announce the drawer purpose.
              Visible heading is rendered inside `children` to preserve the
              caller's existing layout. */}
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
          {children}
        </div>
      </div>
    );
  }

  const modalWidthCap = maxWidthClass ?? "max-w-xl";
  if (hideChrome) {
    // Bare modal layout: DialogShell only provides the backdrop, focus trap,
    // Escape handler, and role/aria attributes. The caller owns the entire
    // panel (background, borders, header, body) so existing visual layouts
    // can migrate without redesign.
    return (
      <div
        className={`fixed inset-0 ${zClass} flex items-center justify-center overflow-y-auto bg-black/80 backdrop-blur-sm p-4`}
        onMouseDown={onBackdropClick}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="relative w-full max-h-[90vh]"
        >
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
          {children}
        </div>
      </div>
    );
  }
  return (
    <div
      className={`fixed inset-0 ${zClass} flex items-start justify-center overflow-y-auto bg-black/70 px-4 py-8`}
      onMouseDown={onBackdropClick}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`w-full ${modalWidthCap} max-h-[90dvh] overflow-y-auto border border-card-border bg-card shadow-2xl`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-card-border bg-card px-5 py-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-[13px] uppercase tracking-[0.18em] text-white font-[family-name:var(--font-heading)]"
            >
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-[11px] text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={closeLabel ?? "Close dialog"}
            className="shrink-0 text-muted hover:text-white text-xl leading-none px-2 py-1"
          >
            &times;
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

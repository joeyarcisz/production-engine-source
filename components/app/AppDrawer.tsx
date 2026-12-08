"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import { AppBrand } from "./AppBrand";
import { AppNav } from "./AppNav";
import {
  MEMBERSHIP_ROLE_LABELS,
  type AppSection,
  type MembershipRoleKey,
} from "@/lib/section-permissions";
import type { TenantBranding } from "@/lib/tenant-branding";

/**
 * Mobile navigation drawer. A lean port of the donor DialogShell drawer variant
 * (components/admin/DialogShell.tsx) carrying only what the shell needs:
 *   - Escape closes the drawer
 *   - backdrop click-outside closes it
 *   - focus moves into the panel on open and is restored to the trigger on close
 *   - Tab is trapped inside the panel while open
 * The auth/owner logic and the modal variant of the donor component are dropped.
 */
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function AppDrawer({
  open,
  onClose,
  branding,
  userName,
  role,
  sections,
}: {
  open: boolean;
  onClose: () => void;
  branding: TenantBranding;
  userName: string;
  role: string;
  sections: readonly AppSection[];
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  const handleClose = useCallback(() => onClose(), [onClose]);

  // Escape to close.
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

  // Focus into the panel on open, trap Tab, restore focus on close.
  useEffect(() => {
    if (!open) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;

    const id = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusables =
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      (focusables[0] ?? panel).focus();
    }, 0);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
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
    if (event.target === event.currentTarget) {
      handleClose();
    }
  }

  return (
    <div className="app-drawer-backdrop" onMouseDown={onBackdropClick}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="app-drawer-panel"
      >
        <h2 id={titleId} className="app-sr-only">
          Workspace navigation
        </h2>
        <button
          type="button"
          className="app-drawer-close"
          aria-label="Close navigation"
          onClick={handleClose}
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
        <AppBrand branding={branding} authority={{ role, sections }} />
        <AppNav
          label="Workspace"
          onNavigate={handleClose}
          role={role}
          sections={sections}
        />
        <div className="app-shell-sidebar-footer">
          <div className="app-shell-user">
            <span aria-hidden="true" />
            {userName}
            <small>({MEMBERSHIP_ROLE_LABELS[role as MembershipRoleKey] ?? role})</small>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { AppBrand } from "./AppBrand";
import { AppNav } from "./AppNav";
import {
  MEMBERSHIP_ROLE_LABELS,
  type AppSection,
  type MembershipRoleKey,
} from "@/lib/section-permissions";
import type { TenantBranding } from "@/lib/tenant-branding";
import Link from "next/link";

/**
 * Desktop sidebar. Hidden below 1024px (app/globals.css @media 1023px), where
 * the mobile drawer takes over. Renders the shared AppNav so the desktop and
 * mobile surfaces cannot drift.
 */
export function AppSidebar({
  branding,
  userName,
  role,
  sections,
}: {
  branding: TenantBranding;
  userName: string;
  role: string;
  sections: readonly AppSection[];
}) {
  return (
    <aside className="app-shell-sidebar">
      <div className="flex h-full flex-col">
        <AppBrand branding={branding} authority={{ role, sections }} />
        <AppNav
          label="Primary"
          role={role}
          sections={sections}
        />
        <div className="mt-auto space-y-3 border-t border-card-border px-4 py-4">
          <div className="sidebar-label flex items-center gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            <span className="h-2 w-2 shrink-0 rounded-full bg-green-500" aria-hidden="true" />
            <span className="truncate">{userName}</span>
            <span className="text-card-border">
              ({MEMBERSHIP_ROLE_LABELS[role as MembershipRoleKey] ?? role})
            </span>
          </div>
          <Link
            href="/"
            title="Back to Site"
            className="sidebar-label flex items-center gap-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-muted transition-colors hover:text-steel"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Site</span>
          </Link>
        </div>
      </div>
    </aside>
  );
}

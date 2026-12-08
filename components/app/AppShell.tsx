"use client";

import { useState } from "react";
import { AppSidebar } from "./AppSidebar";
import { AppDrawer } from "./AppDrawer";
import { AppTopBar } from "./AppTopBar";
import { AppSectionTabs } from "./AppSectionTabs";
import { AppToaster } from "./AppToaster";
import { MembershipAuthorityProvider } from "./membership-authority";
import type { TenantBranding } from "@/lib/tenant-branding";
import type { AppSection } from "@/lib/section-permissions";

/**
 * The runtime tenant shell (Phase 2). The frame every app/app/* module mounts
 * into: a branded sidebar (desktop) or drawer (mobile), a route-derived top bar
 * with real logout, and a scrollable main region for {children}.
 *
 * Presentational adoption of the donor AdminShell (components/admin/AdminShell)
 * with the donor's auth/owner logic dropped: no glmOnlyAdminNav injection, no
 * password-cookie logout. Native session auth owns identity.
 *
 * `platformOwner` is decided on the server (app/app/layout.tsx) and passed in,
 * never computed here. It only adds nav entries. The pages themselves are
 * enforced by requirePlatformOwner(), so a forged prop reveals nothing.
 */
export function AppShell({
  branding,
  userName,
  role,
  platformOwner = false,
  sections,
  children,
}: {
  branding: TenantBranding;
  userName: string;
  role: string;
  platformOwner?: boolean;
  /** Sections this membership holds; decided on the server, see AppNav. */
  sections: readonly AppSection[];
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const accent = branding.accentColor;

  const shellStyle = accent
    ? ({ "--tenant-accent": accent } as React.CSSProperties)
    : undefined;

  return (
    <div className="app-shell" style={shellStyle}>
      <a href="#app-main" className="app-shell-skip">
        Skip to content
      </a>
      {accent ? (
        <div className="app-shell-accent-bar" aria-hidden="true" />
      ) : null}
      <AppSidebar
        branding={branding}
        userName={userName}
        role={role}
        sections={sections}
      />
      <AppDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        branding={branding}
        userName={userName}
        role={role}
        sections={sections}
      />
      <AppTopBar
        branding={branding}
        onToggleDrawer={() => setDrawerOpen((value) => !value)}
        userName={userName}
        role={role}
        sections={sections}
        platformOwner={platformOwner}
      />
      {/* Published for everything below, which is where the pages live. The
          sidebar and drawer above take the same two values directly; this is
          the same authority, not a second one. */}
      <main id="app-main" className="app-shell-main">
        <AppSectionTabs role={role} sections={sections} />
        <MembershipAuthorityProvider authority={{ role, sections }}>
          {children}
        </MembershipAuthorityProvider>
      </main>
      <AppToaster />
    </div>
  );
}

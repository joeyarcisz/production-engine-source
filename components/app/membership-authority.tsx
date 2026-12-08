"use client";

import { createContext, useContext } from "react";
import type { MembershipAuthority } from "@/lib/section-permissions";

/**
 * THE VIEWER'S AUTHORITY, AVAILABLE TO ANY CLIENT COMPONENT THAT DRAWS A LINK.
 *
 * The sidebar has always had this: app/app/layout.tsx resolves the membership
 * and hands AppShell a role and a section list, which AppNav passes to
 * filterAppNav. Everything else that prints an href inside the shell had no way
 * to ask, so it printed all of them. PageGuidance is the clearest case: it
 * renders on every workspace surface through AdminPaper, and its exit strip
 * offered "New intake", "AI estimator" and "Estimates" to a membership granted
 * none of them.
 *
 * A context rather than a prop because the components that need the answer sit
 * many levels below the shell, behind AdminPaper and its two finance siblings,
 * and none of the hundred pages in between has any business carrying an
 * authority through. It is the same value the sidebar already uses, published
 * once at the top instead of re-derived anywhere.
 *
 * IT DECIDES NOTHING. Enforcement is app/app/layout.tsx for pages and
 * withTenantRoute for routes; both read the membership row on the server. A
 * forged value here changes which links a person is OFFERED and nothing about
 * which pages open.
 */
const MembershipAuthorityContext = createContext<MembershipAuthority | null>(
  null,
);

export function MembershipAuthorityProvider({
  authority,
  children,
}: {
  authority: MembershipAuthority;
  children: React.ReactNode;
}) {
  return (
    <MembershipAuthorityContext.Provider value={authority}>
      {children}
    </MembershipAuthorityContext.Provider>
  );
}

/**
 * The viewer's authority, or null when nothing published one.
 *
 * Null is not "everything", and callers must not read it that way. Every
 * surface that renders PageGuidance today sits under AppShell, so the provider
 * is always there; a future tree that forgets it should quietly stop offering
 * links rather than start offering all of them.
 */
export function useMembershipAuthority(): MembershipAuthority | null {
  return useContext(MembershipAuthorityContext);
}

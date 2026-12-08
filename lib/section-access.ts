/**
 * The explicit section gate, for routes that do not go through
 * `withTenantRoute`.
 *
 * Most API routes enter the tenant scope through lib/route-tenant.ts, which
 * derives the section from the URL and enforces it without the route doing
 * anything. A handful use `withAppTenant` instead, the AI and intake
 * endpoints, which stream and need the scope shaped differently, and those
 * would otherwise sit inside a gated tree with nothing checking the grant.
 *
 * Rather than leave that to reviewer memory, the build gate
 * (scripts/check-section-permissions.ts) requires every route under a gated
 * prefix to show one of the two seams. A route on the second seam calls this
 * at the top and declares the section by name:
 *
 *   const denied = await requireSection("estimates");
 *   if (denied) return denied;
 *
 * Returns a 403 Response to hand straight back, or null when the caller holds
 * the section. No session at all also returns 403 rather than 401: the route's
 * own auth guard runs immediately after and owns that distinction, and
 * answering 401 here would let an unauthenticated caller tell a section they
 * lack from one that does not exist.
 */
import { NextResponse } from "next/server";
import { getSession, tenantContextFromSession } from "./app-auth";
import { canAccessSection, type AppSection } from "./section-permissions";

function forbidden(section: AppSection): NextResponse {
  return NextResponse.json(
    {
      error: "You do not have access to this section of the workspace.",
      section,
    },
    { status: 403 },
  );
}

export async function requireSection(
  section: AppSection,
): Promise<NextResponse | null> {
  const ctx = await tenantContextFromSession(await getSession());
  if (!ctx) return forbidden(section);
  // `ctx.sections` already has the role bypass applied at the auth seam, so
  // this is a plain membership check against the resolved list.
  if (!canAccessSection(ctx.role, { sections: ctx.sections ?? [] }, section)) {
    return forbidden(section);
  }
  return null;
}

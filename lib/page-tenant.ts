/**
 * Page-level clone seam (GLM Admin clone). Donor RSC pages read Prisma bare
 * (their extension resolves the tenant from the cookie); PE pages run the
 * donor body VERBATIM inside an explicit tenant scope with the workspace
 * timezone stamped (TenantConfig.ianaTimezone → lib/dates). Returns null
 * when there is no session, callers render their sign-in fallback.
 */
import { getPageTenant } from "./app-auth";
import { withTenant, type TenantContext } from "./tenant-context";
import { prisma } from "./prisma";
import { withRequestScope } from "./observability/request-scope";

/**
 * The tenant context a page runs in, resolved ONCE, including the workspace
 * timezone. Exists for pages that stream part of their body behind an in-page
 * <Suspense>: the streamed child renders in a LATER React pass, after the
 * page's own tenant scope has unwound, so it has to re-enter scope itself
 * (same trap as components/admin/traffic/TrafficCockpitSummary.tsx). Handing
 * it this context lets it call withTenant() directly instead of
 * runPageInTenantScope(), which would repeat the auth and TenantConfig reads
 * and give back the latency the boundary was added to save.
 *
 * The TenantConfig read is deliberately part of this: it is a real
 * tenant-scoped query, so it runs ABOVE the Suspense boundary while the HTTP
 * status can still change. A broken tenant scope or an unreachable database
 * therefore still produces a 500 rather than a streamed 200: the exact
 * failure tests/e2e/authenticated-status-codes.spec.ts exists to catch.
 *
 * Returns null when there is no session; callers redirect to sign-in.
 */
export async function resolvePageTenantContext(): Promise<TenantContext | null> {
  return withRequestScope(async () => {
    const page = await getPageTenant();
    if (!page) return null;
    const base = {
      tenantId: page.ctx.tenantId,
      userId: page.ctx.userId,
      role: page.ctx.role,
      accessibleProjectIds: page.ctx.accessibleProjectIds,
      // Carried so a page BODY can ask what the viewer is allowed to see, not
      // just the layout above it. Getting Started counts rows and prints links
      // across the whole product, so it has to filter both by these grants.
      sections: page.ctx.sections,
    };
    const config = await withTenant(base, () =>
      prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
    );
    return { ...base, timezone: config?.ianaTimezone ?? undefined };
  });
}

export async function runPageInTenantScope<T>(fn: () => T | Promise<T>): Promise<T | null> {
  return withRequestScope(async () => {
    const page = await getPageTenant();
    if (!page) return null;
    const base = {
      tenantId: page.ctx.tenantId,
      userId: page.ctx.userId,
      role: page.ctx.role,
      accessibleProjectIds: page.ctx.accessibleProjectIds,
      // Carried so a page BODY can ask what the viewer is allowed to see, not
      // just the layout above it. Getting Started counts rows and prints links
      // across the whole product, so it has to filter both by these grants.
      sections: page.ctx.sections,
    };
    return withTenant(base, async () => {
      const config = await prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } });
      return withTenant({ ...base, timezone: config?.ianaTimezone ?? undefined }, fn);
    });
  });
}

/**
 * Layer A of the three-layer tenant isolation design: an AsyncLocalStorage
 * request context. Entered once per request by the auth wrapper (S4) or
 * explicitly by scripts; consulted by the Prisma scoping extension (Layer B,
 * lib/prisma.ts) so every scoped query is stamped/filtered even if a route
 * forgets its own assert.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { setAdminTimeZoneResolver } from "./dates";
import type { AppSection } from "./section-permissions";

export class TenantContextError extends Error {
  constructor(message = "No tenant context: wrap the call in runWithTenant()") {
    super(message);
    this.name = "TenantContextError";
  }
}

export interface TenantContext {
  tenantId: string;
  userId?: string;
  role?: string;
  /**
   * Donor field-producer scope. null means full tenant access; an array
   * limits project and project-child reads/writes to the assigned projects.
   */
  accessibleProjectIds?: string[] | null;
  permissions?: Record<string, unknown>;
  /**
   * Section grants resolved from the Membership row (lib/section-permissions).
   *
   * It lives HERE, on the ambient context, rather than only on the resolved
   * context the two authority seams hold, because authority is not only a
   * question routes and layouts ask. A page body can need it too: Getting
   * Started renders a map of the whole product and has to know which parts of
   * it the viewer can open before it counts a row or prints a link.
   *
   * Optional, because a context built by hand (tests, scripts, the donor clone
   * seams) may omit it, and every consumer treats undefined as NO GRANTS:
   * deny, never allow. The OWNER/ADMIN role bypass is applied on top by
   * `grantedSections`/`roleHoldsAllSections`, so an owner is never shut out of
   * their own workspace by a context that failed to carry this.
   */
  sections?: AppSection[];
  /** IANA timezone from TenantConfig, stamped at the auth seam; UI date
   *  formatting (lib/dates.ts) resolves it from here. */
  timezone?: string;
  /**
   * Workspace identity, stamped at the auth seam from the Tenant row that
   * every authenticated request already reads.
   *
   * These exist so SERVER analytics can describe a workspace the same way the
   * browser does. `lib/analytics-client.ts` calls `posthog.register()` with
   * tenant_id/tenant_slug/tenant_name/tenant_status/plan_tier, so every event
   * from a signed-in tab carries them. `lib/server-analytics.ts` posts to the
   * capture API directly and nothing registers anything for it, so before this
   * the server's own events (signup_verified, onboarding_step_completed,
   * api_mutation) arrived with no workspace properties at all and could not be
   * filtered or attributed alongside the browser events.
   *
   * All optional: a context built by hand (tests, scripts, public routes with
   * no session) carries none, and analytics stamps only what is present.
   */
  tenantSlug?: string;
  tenantName?: string;
  tenantStatus?: string;
  planTier?: string;
  /**
   * Billing/plan write gate, stamped at the auth seam from Tenant.status.
   * `false` makes the Prisma extension reject every mutation on scoped models
   * (TenantNotWritableError, 402): enforcement lives in the CLIENT, so
   * cloned donor routes are write-safe without per-route opts. Undefined =
   * legacy seams that gate at the wrapper (withAppTenant { write: true }).
   */
  writable?: boolean;
}

type GlobalTenantContextCache = {
  __peTenantContextStorage?: AsyncLocalStorage<TenantContext>;
};

const globalTenantContextCache = globalThis as unknown as GlobalTenantContextCache;
const storage =
  globalTenantContextCache.__peTenantContextStorage ??=
    new AsyncLocalStorage<TenantContext>();

/**
 * Runs `fn` inside a tenant scope. Context propagates across awaits.
 *
 * PITFALL: Prisma queries are lazy promises. They execute on await, not on
 * call. Await them INSIDE `fn` (`runWithTenant(ctx, async () => await q)`);
 * returning an un-awaited query out of the scope executes it outside and
 * fails closed with TenantContextError.
 */
export function runWithTenant<T>(ctx: TenantContext, fn: () => T): T {
  return storage.run({ ...ctx }, fn);
}

/**
 * Async tenant runner, the DEFAULT for application code.
 *
 * Unlike runWithTenant, the callback's result is awaited INSIDE the scope,
 * so lazy thenables (Prisma queries execute on await, not on call) run with
 * the tenant context even when the callback just returns the query:
 *
 *   const rows = await withTenant(ctx, () => prisma.membership.findMany());
 */
export async function withTenant<T>(
  ctx: TenantContext,
  fn: () => T | Promise<T>
): Promise<T> {
  return storage.run({ ...ctx }, async () => await fn());
}

/**
 * Imperatively enter a tenant scope for the REMAINDER of the current async
 * execution (AsyncLocalStorage.enterWith). This exists for the GLM Admin
 * clone seam: donor route bodies call `requireAdminUser()` at the top and
 * then query (no wrapper), so the adapter (lib/admin-auth.ts) enters the
 * scope imperatively and the copied code runs unmodified. Application code
 * that CAN wrap should keep using withTenant/runWithTenant.
 */
export function enterTenantScope(ctx: TenantContext): void {
  storage.enterWith({ ...ctx });
}

/** The current tenant context, or undefined outside any scope. */
export function getTenant(): TenantContext | undefined {
  return storage.getStore();
}

/** The current tenant context; throws TenantContextError outside a scope. */
export function requireTenant(): TenantContext {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new TenantContextError(
      "No tenant context. Authenticated routes enter one via withAppTenant; " +
        "scripts must opt in explicitly with runWithTenant()."
    );
  }
  return ctx;
}


// Server-side date formatting renders in the tenant's configured zone
// (TenantConfig.ianaTimezone, stamped into the context at the auth seam).
// Registered here so ANY server module that touches tenant scope gets it;
// the client bundle never loads this module and keeps lib/dates' UTC default.
setAdminTimeZoneResolver(() => storage.getStore()?.timezone ?? "UTC");

/**
 * Donor-contract aliases (GLM Admin clone, module 3). The donor's production
 * routes read the ambient tenant through these two accessors; PE resolves
 * them from the same AsyncLocalStorage scope the route wrapper enters.
 */
export function getCurrentTenantId(): string | null {
  return getTenant()?.tenantId ?? null;
}

/** Donor field-producer project scope; null means full tenant access. */
export function getCurrentAccessibleProjectIds(): string[] | null {
  return getTenant()?.accessibleProjectIds ?? null;
}

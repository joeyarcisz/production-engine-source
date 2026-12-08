/**
 * GLM Admin clone seam (module 1+): the donor's `requireAdminUser` contract
 * re-implemented on Production Engine's native session auth, so donor route
 * files copy VERBATIM, same call shape, same `SessionUser | NextResponse`
 * return, same instanceof-NextResponse early-exit pattern.
 *
 * What happens underneath is PE, not GLM: pe_session cookie → AuthUser epoch
 * check → Membership re-check inside the tenant scope (lib/app-auth), then
 * the scope is entered IMPERATIVELY (enterTenantScope) with the billing
 * `writable` flag stamped, so every scoped-model mutation in the copied route
 * is write-gated by the Prisma client itself (lib/tenant-scope.ts, 402):
 * no per-route write opts needed.
 *
 * Role mapping: OWNER/ADMIN → "admin", MEMBER → "producer", and
 * FIELD_PRODUCER → "field_producer" (donor vocabulary,
 * used by `adminOnly` checks in copied routes). Donor-only fields the clone
 * UI reads (dashboardVariant, producerOsEnabled, accessibleProjectIds) are
 * pinned to their donor defaults until those subsystems exist in PE.
 */
import { NextResponse } from "next/server";
import { getSession, tenantContextFromSession } from "./app-auth";
import { enterTenantScope } from "./tenant-context";
import { isWritable } from "./billing/enforcement";
import { prisma } from "./prisma";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  permissions: string[];
  dashboardVariant: string | null;
  producerOsEnabled: boolean;
  /** The tenant this session is scoped to (PE: from the verified session). */
  tenantId: string;
  /** null → all projects; array → donor field-producer project scope. */
  accessibleProjectIds: string[] | null;
}

function donorRole(peRole: string | undefined): string {
  if (peRole === "FIELD_PRODUCER") return "field_producer";
  return peRole === "OWNER" || peRole === "ADMIN" ? "admin" : "producer";
}

export async function requireAdminUser(
  options: { adminOnly?: boolean } = {}
): Promise<SessionUser | NextResponse> {
  const session = await getSession();
  const ctx = await tenantContextFromSession(session);
  if (!session || !ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const role = donorRole(ctx.role);
  if (options.adminOnly && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Enter the tenant scope for the remainder of this request. writable comes
  // from Tenant.status: reads always work, mutations 402 at the client level.
  enterTenantScope({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    role: ctx.role,
    accessibleProjectIds: ctx.accessibleProjectIds,
    writable: isWritable(ctx.status),
  });

  // Stamp the tenant's wall-clock zone (TenantConfig DATA, C8) so lib/dates
  // renders in the workspace's own timezone. Re-enter with it when present.
  const config = await prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } });
  if (config?.ianaTimezone) {
    enterTenantScope({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      role: ctx.role,
      accessibleProjectIds: ctx.accessibleProjectIds,
      writable: isWritable(ctx.status),
      timezone: config.ianaTimezone,
    });
  }

  // AuthUser is PLATFORM (readable outside scope); display name for the UI.
  const authUser = await prisma.authUser.findUnique({
    where: { id: session.uid },
    select: { name: true },
  });

  return {
    id: session.uid,
    email: session.email,
    name: authUser?.name ?? session.email.split("@")[0],
    role,
    permissions: [],
    dashboardVariant: null,
    producerOsEnabled: true,
    tenantId: ctx.tenantId,
    accessibleProjectIds: ctx.accessibleProjectIds ?? null,
  };
}

/**
 * Donor-contract: authorize without needing the user object. null = OK.
 * Enters the tenant scope exactly like requireAdminUser.
 */
export async function authorizeRequest(
  options: { adminOnly?: boolean } = {}
): Promise<NextResponse | null> {
  const result = await requireAdminUser(options);
  return result instanceof NextResponse ? result : null;
}

/**
 * PE replacement for the donor's cookie-read + getSessionUser(token) dance
 * (the donor cookie does not exist here; the de-glm gate bans it). Resolves
 * the session from the request cookies and enters the tenant scope. Null =
 * no valid session.
 */
export async function getSessionUserFromRequest(): Promise<SessionUser | null> {
  const result = await requireAdminUser();
  return result instanceof NextResponse ? null : result;
}

/** Donor-compatible alias used by copied admin workflows. */
export async function getSessionUser(_legacyToken?: string): Promise<SessionUser | null> {
  return getSessionUserFromRequest();
}

/**
 * Returns a 404 Response when `projectId` does not belong to `callerTenantId`
 * (or does not exist), otherwise null. Route handlers that load a record by its
 * own unique id are NOT auto-scoped by the tenant Prisma extension (see
 * lib/prisma.ts: "Route handlers must verify ownership"), so a caller from
 * tenant B could otherwise mutate tenant A's commitments, POs, or invoices by
 * guessing an id. Pass the loaded row's projectId and the caller's tenantId
 * (from the session user) before mutating. 404 (not 403) so we don't confirm
 * the row exists to a foreign tenant.
 */
export async function assertProjectTenant(
  projectId: string | null | undefined,
  callerTenantId: string | null | undefined,
): Promise<NextResponse | null> {
  if (!callerTenantId || !projectId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  // findFirst scoped to BOTH id and the caller's tenant: no raw project
  // findUnique (which bypasses tenant scoping), and a foreign-tenant id
  // simply returns no row.
  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: callerTenantId },
    select: { id: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return null;
}

/**
 * The one method assertRelationTenant needs from a Prisma model delegate.
 * Structural, so `prisma.contact`, `prisma.opportunity`, `tx.crewMember`, …
 * all satisfy it without a per-model overload.
 */
export interface ScopedDelegate {
  findFirst(args: {
    where: { id: string };
    select: { id: true };
  }): Promise<{ id: string } | null>;
}

/**
 * Returns a 404 Response when `id`, a client-supplied RELATION foreign key
 * headed for a `data:` payload, does not name a row in the caller's tenant,
 * otherwise null. `null`/`undefined`/`""` pass (an absent optional FK is not
 * an attack).
 *
 * Why this exists: the Prisma scoping extension (lib/tenant-scope.ts) rewrites
 * only the TOP-LEVEL `where` and stamps only a TOP-LEVEL `data.tenantId`. It
 * never looks at relation FKs inside `data`, and every schema relation is a
 * plain `references: [id]`, so Postgres accepts a foreign-tenant FK happily.
 * A tenant-A caller could therefore create a row stamped `tenantId = A` whose
 * `contactId` points at tenant B's contact, then read B's name, email, phone,
 * and billing address back out through any route that `include`s the relation.
 *
 * The check is a single tenant-SCOPED `findFirst`: the extension AND-s
 * `{ tenantId }` into the where of every findFirst on a scoped model, so a
 * foreign-tenant id simply returns no row. Same posture and same helper shape
 * as assertProjectTenant above.
 *
 * 404, not 403: a 403 would confirm that the id EXISTS somewhere in the
 * platform, turning the guard into an oracle a caller could sweep to enumerate
 * other tenants' record ids. 404 makes "belongs to someone else" and "does not
 * exist" indistinguishable.
 *
 * Layer C (scripts/check-tenancy.mjs, rule H4) fails the build on any relation
 * FK written from `body.*` / `parsed.data.*` without one of these above it.
 */
export async function assertRelationTenant(
  delegate: ScopedDelegate,
  id: string | null | undefined,
): Promise<NextResponse | null> {
  if (id === null || id === undefined || id === "") return null;
  const row = await delegate.findFirst({ where: { id }, select: { id: true } });
  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return null;
}

/**
 * Batched assertRelationTenant: validates several FKs from one payload in
 * PARALLEL (one scoped findFirst each, all in flight together) so a route with
 * three optional relations costs one round trip, not three. Returns the first
 * 404 or null.
 */
export async function assertRelationTenants(
  checks: ReadonlyArray<readonly [ScopedDelegate, string | null | undefined]>,
): Promise<NextResponse | null> {
  const results = await Promise.all(
    checks.map(([delegate, id]) => assertRelationTenant(delegate, id)),
  );
  return results.find((result) => result !== null) ?? null;
}

/**
 * Throwing variant of assertRelationTenant, for callers that do not return an
 * HTTP response: lib/ write helpers with several routes above them, and LLM
 * tool executors where a thrown error is what surfaces to the model.
 *
 * Guarding in the helper rather than in each route is deliberate where the
 * helper has multiple callers: it cannot be forgotten at a new call site.
 * Returns the id so it can be used inline in a `data:` payload.
 */
export async function assertRelationTenantOrThrow(
  delegate: ScopedDelegate,
  id: string | null | undefined,
  label: string,
): Promise<string | null> {
  if (id === null || id === undefined || id === "") return null;
  const row = await delegate.findFirst({ where: { id }, select: { id: true } });
  if (!row) throw new Error(`${label} ${id} was not found in this workspace.`);
  return id;
}

const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_RATE_MAX_ATTEMPTS = 5;
const PORTAL_LOGIN_ACTION = "portal_login";

/** Donor-compatible public portal login throttling on the platform ledger. */
export async function isRateLimited(ip: string): Promise<boolean> {
  const count = await prisma.apiRateLimit.count({
    where: {
      ip,
      action: PORTAL_LOGIN_ACTION,
      createdAt: { gte: new Date(Date.now() - LOGIN_RATE_WINDOW_MS) },
    },
  });
  return count >= LOGIN_RATE_MAX_ATTEMPTS;
}

export async function recordFailedLoginAndCheckLimit(ip: string): Promise<boolean> {
  await prisma.apiRateLimit.create({
    data: { ip, action: PORTAL_LOGIN_ACTION },
  });
  return isRateLimited(ip);
}

export async function clearLoginAttempts(ip: string): Promise<void> {
  await prisma.apiRateLimit.deleteMany({
    where: { ip, action: PORTAL_LOGIN_ACTION },
  });
}

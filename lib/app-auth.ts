/**
 * The authenticated-request seam for native sessions (the active identity
 * provider since the 2026-07-09 owner decision to drop Clerk).
 *
 * withAppTenant(fn, options) is the one door into tenant work for route
 * handlers and server actions:
 *  1. read + verify the signed pe_session cookie (HMAC, Web Crypto);
 *  2. load the Tenant the session points at;
 *  3. FAIL-CLOSED membership re-check: the (tenantId, userId) Membership row
 *     must still exist: a member removed after login is locked out on the
 *     next request even with a live cookie;
 *  3b. FAIL-CLOSED session-registry check: the UserSession row the token's
 *     `sid` names must still be live. A revoked session is dead on the next
 *     request without touching the member's password;
 *  3c. the membership's section grants are read here and carried on the
 *     context, so the two authority seams (app/app/layout.tsx for pages,
 *     lib/route-tenant.ts for routes) decide from the same row without a
 *     second query;
 *  4. enter the tenant scope through the same gated runner the platform has
 *     always used (role minimum against the Membership row, billing write
 *     gate), so every isolation/RBAC test keeps protecting this path.
 */
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { runWithTenant } from "./tenant-context";
import {
  enterTenantGated,
  type TenantGateOptions,
  type ResolvedTenantContext,
} from "./tenant-gate";
import {
  SESSION_COOKIE,
  getSessionSecret,
  verifySessionToken,
  type SessionPayload,
} from "./session-auth";
import { touchSession } from "./session-registry";
import { grantedSections } from "./section-permissions";

export class NoSessionError extends Error {
  readonly httpStatus = 401;
  constructor(message = "Sign in to continue.") {
    super(message);
    this.name = "NoSessionError";
  }
}

/** Verified session payload from the request cookie, or null. Reads only. */
export async function getSession(): Promise<SessionPayload | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token, getSessionSecret());
}

/**
 * Resolve the session to a tenant context, re-checking membership. Returns
 * null when there is no valid session, no such tenant, or no membership row.
 */
export async function tenantContextFromSession(
  session: SessionPayload | null,
): Promise<ResolvedTenantContext | null> {
  if (!session) return null;
  // Session-epoch check: a token is only valid while its tv matches the user's
  // current tokenVersion. A password change bumps tokenVersion, so every older
  // cookie fails here (AuthUser is a PLATFORM model, readable outside scope).
  const user = await prisma.authUser.findUnique({
    where: { id: session.uid },
    select: { tokenVersion: true },
  });
  if (!user || user.tokenVersion !== session.tv) return null;
  // Tenant is a ROOT model: readable on the scoped client outside a scope.
  //
  // `trialEndsAt` is here rather than in a query of its own. This read already
  // runs on every authenticated request, so one more column on it costs no
  // round trip, while a separate lookup in app/app/layout.tsx would add one to
  // all 191 pages under /app just to print a number in a banner.
  const tenant = await prisma.tenant.findUnique({
    where: { id: session.tid },
    // slug/name/planTier ride along for the same reason trialEndsAt does: the
    // row is already being read, so the extra columns cost no round trip.
    // Server analytics needs them to describe a workspace the way the browser
    // does (lib/tenant-context.ts, lib/server-analytics.ts).
    select: {
      id: true,
      status: true,
      trialEndsAt: true,
      createdAt: true,
      slug: true,
      name: true,
      planTier: true,
    },
  });
  if (!tenant) return null;
  // Membership + session-registry re-check inside the tenant's own scope
  // (scoped client). Await INSIDE the scope: Prisma queries are lazy and
  // execute on await. Both reads are scoped `findFirst`, never `findUnique`,
  // so a session id from another workspace returns no row rather than
  // leaking one.
  const access = await runWithTenant(
    { tenantId: tenant.id },
    async () => {
      const [membership, live] = await Promise.all([
        prisma.membership.findFirst({
          where: { clerkUserId: session.uid, status: "ACTIVE" },
          select: { role: true, permissions: true },
        }),
        prisma.userSession.findFirst({
          where: {
            id: session.sid,
            userId: session.uid,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true, lastSeenAt: true },
        }),
      ]);
      // No membership → removed from the workspace. No live row → the session
      // was revoked or expired. Either one ends the request.
      if (!membership || !live) return null;
      await touchSession(live.id, live.lastSeenAt);
      const accessibleProjectIds =
        membership.role === "FIELD_PRODUCER"
          ? (
              await prisma.projectMember.findMany({
                where: { userId: session.uid },
                select: { projectId: true },
              })
            ).map((row) => row.projectId)
          : null;
      return {
        role: membership.role,
        permissions: membership.permissions,
        accessibleProjectIds,
      };
    },
  );
  if (!access) return null;
  return {
    tenantId: tenant.id,
    userId: session.uid,
    role: access.role,
    accessibleProjectIds: access.accessibleProjectIds,
    // Section grants live on the MEMBERSHIP, so the same person carries
    // different authority in each workspace they belong to.
    sections: grantedSections(access.role, access.permissions),
    status: tenant.status,
    trialEndsAt: tenant.trialEndsAt,
    tenantCreatedAt: tenant.createdAt,
    tenantSlug: tenant.slug,
    tenantName: tenant.name,
    tenantStatus: tenant.status,
    planTier: tenant.planTier,
  };
}

/** The seam: session → tenant scope with role/billing gates. Throws 401 without one. */
export async function withAppTenant<T>(
  fn: (ctx: ResolvedTenantContext) => T | Promise<T>,
  options: TenantGateOptions = {},
): Promise<T> {
  const ctx = await tenantContextFromSession(await getSession());
  if (!ctx) throw new NoSessionError();
  return enterTenantGated(ctx, fn, options);
}

/**
 * Page-level helper: verified session + tenant context + display email, or
 * null (middleware normally redirects first; pages stay defensive).
 */
export async function getPageTenant(): Promise<{
  ctx: ResolvedTenantContext;
  email: string;
  userName: string;
} | null> {
  const session = await getSession();
  const ctx = await tenantContextFromSession(session);
  if (!session || !ctx) return null;
  const user = await prisma.authUser.findUnique({
    where: { id: session.uid },
    select: { name: true },
  });
  return {
    ctx,
    email: session.email,
    userName: user?.name?.trim() || session.email,
  };
}

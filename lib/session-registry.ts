/**
 * The session registry: one door for minting, touching, and revoking a
 * `pe_session`.
 *
 * A signed HMAC token is stateless, which is what made sessions fast and also
 * what made them impossible to manage: an owner who let a freelancer go could
 * see nothing and revoke nothing short of bumping AuthUser.tokenVersion, which
 * signs that person out of every workspace at once. Now every token is minted
 * against a UserSession row and carries its id as `sid`; lib/app-auth.ts
 * refuses a token whose row is missing, revoked, or expired.
 *
 * Every function here runs inside an explicit tenant scope. UserSession is a
 * SCOPED model (lib/model-registry.ts), so the Prisma extension stamps and
 * filters `tenantId`: a workspace can only ever list or revoke its own
 * sessions, even if a caller passes a foreign id.
 */
import { prisma } from "./prisma";
import { withTenant } from "./tenant-context";
import {
  SESSION_TTL_SECONDS,
  getSessionSecret,
  signSessionToken,
} from "./session-token";

/**
 * How stale `lastSeenAt` may get before a request pays for an UPDATE. The
 * value only drives the revoke UI's "last active" column, so buying accuracy
 * with a write on every authenticated request would be a bad trade.
 */
export const SESSION_TOUCH_WINDOW_MS = 10 * 60 * 1000;

/** Trimmed User-Agent, a device hint for the revoke list, nothing more. */
function deviceHint(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  return userAgent.trim().slice(0, 200) || null;
}

function clientIp(headers: Headers | null | undefined): string | null {
  if (!headers) return null;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64) || null;
  return headers.get("x-real-ip")?.slice(0, 64) || null;
}

export interface IssueSessionInput {
  userId: string;
  tenantId: string;
  email: string;
  /** AuthUser.tokenVersion at issue time; signed in as `tv`. */
  tokenVersion: number;
  /** Request headers, for the device hint. Optional: scripts have none. */
  headers?: Headers | null;
}

/**
 * Create the UserSession row and return a signed token bound to it.
 *
 * Row first, then signature: a token must never exist without the row that
 * makes it revocable. If the insert fails, no cookie is issued.
 */
export async function issueSession(
  input: IssueSessionInput,
): Promise<{ token: string; sessionId: string }> {
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_SECONDS * 1000);

  const session = await withTenant({ tenantId: input.tenantId }, async () => {
    // Opportunistic prune of this member's dead rows, so a person who signs in
    // from many devices over a year does not turn their own session list into
    // a scroll. Bounded by (tenant, user); costs one indexed delete.
    await prisma.userSession
      .deleteMany({
        where: { userId: input.userId, expiresAt: { lt: new Date(now) } },
      })
      .catch(() => undefined);

    return prisma.userSession.create({
      data: {
        // Stated explicitly even though the scoped extension stamps it: the
        // model keeps its Tenant relation for the delete cascade, and Prisma
        // requires the owning side to be named at the type level.
        tenantId: input.tenantId,
        userId: input.userId,
        email: input.email,
        tokenVersion: input.tokenVersion,
        userAgent: deviceHint(input.headers?.get("user-agent")),
        ipAddress: clientIp(input.headers),
        expiresAt,
      },
      select: { id: true },
    });
  });

  const token = await signSessionToken(
    {
      sid: session.id,
      uid: input.userId,
      tid: input.tenantId,
      email: input.email,
      tv: input.tokenVersion,
    },
    getSessionSecret(),
  );
  return { token, sessionId: session.id };
}

/**
 * Throttled `lastSeenAt` bump. Call inside an existing tenant scope. Never
 * throws: a failed touch is a cosmetic loss, not a reason to fail a request.
 */
export async function touchSession(
  sessionId: string,
  lastSeenAt: Date,
  now = new Date(),
): Promise<void> {
  if (now.getTime() - lastSeenAt.getTime() < SESSION_TOUCH_WINDOW_MS) return;
  await prisma.userSession
    .updateMany({ where: { id: sessionId }, data: { lastSeenAt: now } })
    .catch(() => undefined);
}

/**
 * Revoke one session. Call inside the revoking workspace's tenant scope.
 * `updateMany` (not `update`) so a foreign or unknown id is a no-op returning
 * 0 instead of an error that would confirm the id exists somewhere.
 */
export async function revokeSession(
  sessionId: string,
  revokedBy: string,
): Promise<number> {
  const result = await prisma.userSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date(), revokedBy },
  });
  return result.count;
}

/**
 * Revoke every live session a member holds IN THIS WORKSPACE. Their sessions
 * in other workspaces are untouched. That is the point of scoping the
 * registry: firing a freelancer from one production company must not sign
 * them out of another company's workspace.
 */
export async function revokeSessionsForUser(
  userId: string,
  revokedBy: string,
): Promise<number> {
  const result = await prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedBy },
  });
  return result.count;
}

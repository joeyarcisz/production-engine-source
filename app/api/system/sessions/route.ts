/**
 * Who is signed in to this workspace, and the bulk revoke.
 *
 * Before the session registry there was no answer to the first question and no
 * mechanism for the second: a `pe_session` cookie is a signed token, so the
 * only lever an owner had was changing someone's password. Now every session
 * is a row, and an owner can end one device or all of them.
 *
 * UserSession is a SCOPED model, so the tenant scope this route runs in is
 * what limits the listing: there is no tenantId filter to forget, and a
 * session belonging to another workspace cannot appear here or be revoked
 * from here.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { revokeSessionsForUser } from "@/lib/session-registry";

/** Sessions ended more than this long ago drop off the list. */
const REVOKED_HISTORY_MS = 7 * 24 * 60 * 60 * 1000;

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;

  const since = new Date(Date.now() - REVOKED_HISTORY_MS);
  const rows = await prisma.userSession.findMany({
    where: { OR: [{ revokedAt: null }, { revokedAt: { gte: since } }] },
    orderBy: { lastSeenAt: "desc" },
    take: 200,
  });

  // A password change bumps AuthUser.tokenVersion, which kills every token
  // that account holds, including ones issued in workspaces this route cannot
  // see, so it cannot revoke those rows itself. Comparing the stored epoch
  // against the live one is what keeps the list from calling a dead session
  // live. AuthUser is a PLATFORM model, readable outside the tenant scope.
  const users = await prisma.authUser.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.userId))] } },
    select: { id: true, name: true, tokenVersion: true },
  });
  const byId = new Map(users.map((user) => [user.id, user]));
  const now = Date.now();

  return NextResponse.json({
    sessions: rows.map((row) => {
      const user = byId.get(row.userId);
      const stale = user ? user.tokenVersion !== row.tokenVersion : true;
      return {
        id: row.id,
        userId: row.userId,
        email: row.email,
        name: user?.name ?? row.email,
        device: row.userAgent,
        ipAddress: row.ipAddress,
        createdAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        active:
          row.revokedAt === null && row.expiresAt.getTime() > now && !stale,
        isCurrentUser: row.userId === auth.id,
      };
    }),
  });
}

/**
 * Bulk revoke: every live session one member holds IN THIS WORKSPACE. Their
 * sessions elsewhere are untouched, which is the point of scoping the
 * registry: letting a freelancer go from one production company must not
 * sign them out of another company's workspace.
 */
async function DELETEInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;

  const userId = new URL(request.url).searchParams.get("userId");
  if (!userId) {
    return NextResponse.json(
      { error: "A userId is required to revoke sessions in bulk." },
      { status: 400 },
    );
  }
  const revoked = await revokeSessionsForUser(userId, auth.id);
  return NextResponse.json({ revoked });
}

export const GET = withTenantRoute(GETInner);
export const DELETE = withTenantRoute(DELETEInner);

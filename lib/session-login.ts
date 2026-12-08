/**
 * The last step of every sign-in path (password only, or password then a
 * second-step code): resolve the workspace, register the session row, and set
 * the signed pe_session cookie. Kept in one place so the two paths cannot
 * drift apart on cookie flags or the membership rule.
 */
import { NextResponse } from "next/server";
import { findMembershipTenantIds } from "@/lib/auth-login";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/session-auth";
import { issueSession } from "@/lib/session-registry";
import { secureCookies } from "@/lib/cookie-security";

export const NO_WORKSPACE = { error: "This account has no workspace yet. Contact your producer." };

/** First workspace id for the user, or null when they belong to none. */
export async function firstWorkspaceId(userId: string): Promise<string | null> {
  // Native users store AuthUser.id in Membership.clerkUserId. The cross-tenant
  // read is quarantined in lib/auth-login.ts: identity precedes tenant scope.
  const tenantIds = await findMembershipTenantIds(userId);
  return tenantIds[0] ?? null;
}

export async function signedInResponse(
  user: { id: string; email: string; tokenVersion: number },
  tenantId: string,
  request: Request,
): Promise<NextResponse> {
  // Registry row first, then the signed token that points at it: a cookie
  // must never exist without the row that makes it revocable.
  const { token } = await issueSession({
    userId: user.id,
    tenantId,
    email: user.email,
    tokenVersion: user.tokenVersion,
    headers: request.headers,
  });
  const response = NextResponse.json({ ok: true, href: "/app" });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}
